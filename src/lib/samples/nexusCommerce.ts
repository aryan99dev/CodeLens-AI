export const NEXUS_COMMERCE_FILES: Record<string, string> = {
  "src/server.ts": `import express from "express";
import { productsRouter } from "./routes/products";
import { ordersRouter } from "./routes/orders";
import { cartRouter } from "./routes/cart";
import { requireAuth } from "./middleware/auth";
import { requestLogger } from "./lib/http";
import { createLogger } from "./lib/logger";
import { connectDatabase } from "./db/client";

const log = createLogger("server");
const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(requestLogger);

app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "nexus-commerce-api" });
});

app.use("/api/products", productsRouter);
app.use("/api/cart", requireAuth, cartRouter);
app.use("/api/orders", requireAuth, ordersRouter);

export async function start(port: number = Number(process.env.PORT ?? 4000)): Promise<void> {
  await connectDatabase();
  app.listen(port, () => {
    log.info("nexus-commerce-api listening on port " + port);
  });
}

start().catch((error: unknown) => {
  log.error("failed to start server", error);
  process.exit(1);
});
`,

  "src/routes/products.ts": `import { Router } from "express";
import { listProducts, findProduct } from "../services/catalog";
import { priceFor } from "../services/pricing";
import { sendError, parsePagination } from "../lib/http";
import type { ProductQuery } from "../types";

export const productsRouter = Router();

productsRouter.get("/", (request, response) => {
  const { page, pageSize } = parsePagination(request.query);
  const query: ProductQuery = {
    page,
    pageSize,
    category: typeof request.query.category === "string" ? request.query.category : undefined,
    search: typeof request.query.q === "string" ? request.query.q : undefined,
  };

  const result = listProducts(query);
  response.json({
    ...result,
    items: result.items.map((product) => ({ ...product, price: priceFor(product) })),
  });
});

productsRouter.get("/:id", (request, response) => {
  const product = findProduct(request.params.id);
  if (!product) {
    sendError(response, 404, "PRODUCT_NOT_FOUND", "No product matches " + request.params.id);
    return;
  }
  response.json({ ...product, price: priceFor(product) });
});
`,

  "src/routes/cart.ts": `import { Router } from "express";
import { findProduct } from "../services/catalog";
import { priceFor } from "../services/pricing";
import { reserveStock } from "../services/inventory";
import { sendError } from "../lib/http";
import { addMoney, toMoney } from "../lib/money";
import type { CartLine } from "../types";

export const cartRouter = Router();

const carts = new Map<string, CartLine[]>();

cartRouter.get("/", (request, response) => {
  const lines = carts.get(request.user.id) ?? [];
  const total = lines.reduce((sum, line) => addMoney(sum, line.subtotal), toMoney(0));
  response.json({ lines, total });
});

cartRouter.post("/items", async (request, response) => {
  const product = findProduct(String(request.body.productId ?? ""));
  if (!product) {
    sendError(response, 404, "PRODUCT_NOT_FOUND", "Unknown product");
    return;
  }

  const quantity = Math.max(1, Number(request.body.quantity ?? 1));
  const reserved = await reserveStock(product.id, quantity);
  if (!reserved) {
    sendError(response, 409, "OUT_OF_STOCK", "Only " + product.stock + " units available");
    return;
  }

  const unitPrice = priceFor(product, quantity);
  const subtotal = toMoney(unitPrice.amount * quantity);
  const lines = carts.get(request.user.id) ?? [];
  lines.push({ productId: product.id, name: product.name, quantity, unitPrice, subtotal });
  carts.set(request.user.id, lines);

  response.status(201).json({ lines, added: product.id });
});

cartRouter.delete("/items/:productId", (request, response) => {
  const lines = carts.get(request.user.id) ?? [];
  carts.set(request.user.id, lines.filter((line) => line.productId !== request.params.productId));
  response.status(204).end();
});
`,

  "src/routes/orders.ts": `import { Router } from "express";
import { createOrder, listOrdersForUser } from "../services/orders";
import { sendError } from "../lib/http";
import type { CheckoutPayload } from "../types";

export const ordersRouter = Router();

ordersRouter.get("/", (request, response) => {
  response.json({ items: listOrdersForUser(request.user.id) });
});

ordersRouter.post("/", (request, response) => {
  const payload: CheckoutPayload = request.body;
  if (!payload.items || payload.items.length === 0) {
    sendError(response, 400, "EMPTY_CART", "An order requires at least one line item");
    return;
  }

  try {
    const order = createOrder(request.user.id, payload);
    response.status(201).json(order);
  } catch (error) {
    const message = error instanceof Error ? error.message : "checkout failed";
    sendError(response, 422, "CHECKOUT_FAILED", message);
  }
});

ordersRouter.get("/:id", (request, response) => {
  const order = listOrdersForUser(request.user.id).find((entry) => entry.id === request.params.id);
  if (!order) {
    sendError(response, 404, "ORDER_NOT_FOUND", "Order not found");
    return;
  }
  response.json(order);
});
`,

  "src/services/catalog.ts": `import { query } from "../db/client";
import { productRowSchema, type ProductRow } from "../db/schema";
import type { Product, ProductQuery } from "../types";

const cache = new Map<string, Product>();

function mapRow(row: ProductRow): Product {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    basePrice: row.base_price,
    currency: row.currency,
    stock: row.stock,
    tags: row.tags ?? [],
  };
}

export function listProducts(input: ProductQuery): { items: Product[]; total: number } {
  const offset = (input.page - 1) * input.pageSize;
  const rows = query(
    "SELECT * FROM products WHERE ($1::text IS NULL OR category = $1) " +
      "AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%') " +
      "ORDER BY name LIMIT $3 OFFSET $4",
    [input.category ?? null, input.search ?? null, input.pageSize, offset],
  );

  const items = rows.map((row) => mapRow(productRowSchema.parse(row)));
  return { items, total: items.length };
}

export function findProduct(id: string): Product | undefined {
  const cached = cache.get(id);
  if (cached) return cached;

  const rows = query("SELECT * FROM products WHERE id = $1 LIMIT 1", [id]);
  const first = rows[0];
  if (!first) return undefined;

  const product = mapRow(productRowSchema.parse(first));
  cache.set(product.id, product);
  return product;
}

export function invalidateCatalog(id?: string): void {
  if (id) {
    cache.delete(id);
    return;
  }
  cache.clear();
}
`,

  "src/services/pricing.ts": `import { addMoney, multiplyMoney, toMoney, type Money } from "../lib/money";
import type { Product } from "../types";

const VOLUME_DISCOUNT_THRESHOLD = 10;
const VOLUME_DISCOUNT_RATE = 0.08;

export function discountRateFor(quantity: number): number {
  if (quantity >= 50) return 0.15;
  if (quantity >= VOLUME_DISCOUNT_THRESHOLD) return VOLUME_DISCOUNT_RATE;
  return 0;
}

export function priceFor(product: Product, quantity: number = 1): Money {
  const base = toMoney(product.basePrice, product.currency);
  const subtotal = multiplyMoney(base, quantity);
  const rate = discountRateFor(quantity);
  if (rate === 0) return subtotal;

  const discount = toMoney(Math.round(subtotal.amount * rate), subtotal.currency);
  return addMoney(subtotal, toMoney(-discount.amount, subtotal.currency));
}

export function shippingFor(total: Money, expedited: boolean): Money {
  if (expedited) return toMoney(1499, total.currency);
  if (total.amount >= 7500) return toMoney(0, total.currency);
  return toMoney(599, total.currency);
}

export function taxFor(total: Money, region: string): Money {
  const rates: Record<string, number> = { US: 0.0825, EU: 0.2, UK: 0.2, CA: 0.13 };
  return toMoney(Math.round(total.amount * (rates[region] ?? 0)), total.currency);
}
`,

  "src/services/inventory.ts": `import { query, transaction } from "../db/client";
import { createLogger } from "../lib/logger";

const log = createLogger("inventory");

export async function reserveStock(productId: string, quantity: number): Promise<boolean> {
  return transaction(async (client) => {
    const rows = client.query("SELECT stock FROM products WHERE id = $1 FOR UPDATE", [productId]);
    const stock = Number(rows[0]?.stock ?? 0);
    if (stock < quantity) {
      log.warn("reservation rejected", { productId, quantity, stock });
      return false;
    }

    client.run("UPDATE products SET stock = stock - $1 WHERE id = $2", [quantity, productId]);
    return true;
  });
}

export async function releaseStock(productId: string, quantity: number): Promise<void> {
  query("UPDATE products SET stock = stock + $1 WHERE id = $2", [quantity, productId]);
}

export async function lowStockReport(threshold: number = 5): Promise<Array<{ id: string; stock: number }>> {
  const rows = query("SELECT id, stock FROM products WHERE stock <= $1 ORDER BY stock", [threshold]);
  return rows.map((row) => ({ id: String(row.id), stock: Number(row.stock) }));
}
`,

  "src/services/orders.ts": `import { randomUUID } from "node:crypto";
import { findProduct } from "./catalog";
import { priceFor, shippingFor, taxFor } from "./pricing";
import { reserveStock } from "./inventory";
import { addMoney, toMoney } from "../lib/money";
import { query } from "../db/client";
import type { CheckoutPayload, Order, OrderLine } from "../types";

const orders = new Map<string, Order>();

export function createOrder(userId: string, payload: CheckoutPayload): Order {
  const lines: OrderLine[] = [];

  for (const item of payload.items) {
    const product = findProduct(item.productId);
    if (!product) throw new Error("Unknown product " + item.productId);
    if (!reserveStock(product.id, item.quantity)) {
      throw new Error("Insufficient stock for " + product.name);
    }

    const unitPrice = priceFor(product, item.quantity);
    lines.push({
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      unitPrice,
      subtotal: toMoney(unitPrice.amount * item.quantity),
    });
  }

  const subtotal = lines.reduce((sum, line) => addMoney(sum, line.subtotal), toMoney(0));
  const shipping = shippingFor(subtotal, Boolean(payload.expedited));
  const tax = taxFor(subtotal, payload.region);
  const total = addMoney(addMoney(subtotal, shipping), tax);

  const order: Order = {
    id: randomUUID(),
    userId,
    lines,
    subtotal,
    shipping,
    tax,
    total,
    status: "pending",
    createdAt: new Date().toISOString(),
  };

  orders.set(order.id, order);
  query("INSERT INTO orders (id, user_id, total, status) VALUES ($1, $2, $3, $4)", [
    order.id,
    userId,
    total.amount,
    order.status,
  ]);

  return order;
}

export function listOrdersForUser(userId: string): Order[] {
  return Array.from(orders.values()).filter((order) => order.userId === userId);
}
`,

  "src/db/client.ts": `import { createLogger } from "../lib/logger";
import type { Row } from "../types";

const log = createLogger("db");

export interface QueryClient {
  query: (sql: string, params?: unknown[]) => Row[];
  run: (sql: string, params?: unknown[]) => void;
}

let connected = false;
let pool: QueryClient | null = null;

export async function connectDatabase(): Promise<void> {
  if (connected) return;
  connected = true;
  log.info("database connection established", { url: process.env.DATABASE_URL ? "configured" : "memory" });
}

export function query(sql: string, params: unknown[] = []): Row[] {
  if (!pool) return [];
  return pool.query(sql, params);
}

export async function transaction<T>(work: (client: QueryClient) => T): Promise<T> {
  if (!pool) {
    throw new Error("database is not connected");
  }
  try {
    return work(pool);
  } catch (error) {
    log.error("transaction rolled back", error);
    throw error;
  }
}

export function setPool(next: QueryClient | null): void {
  pool = next;
}
`,

  "src/db/schema.ts": `import { z } from "zod";

export const productRowSchema = z.object({
  id: z.string().uuid(),
  sku: z.string().min(3),
  name: z.string(),
  category: z.string(),
  base_price: z.number().int().nonnegative(),
  currency: z.string().length(3),
  stock: z.number().int().nonnegative(),
  tags: z.array(z.string()).nullable().optional(),
});

export const orderRowSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string(),
  total: z.number().int().nonnegative(),
  status: z.enum(["pending", "paid", "shipped", "cancelled"]),
  created_at: z.string(),
});

export type ProductRow = z.infer<typeof productRowSchema>;
export type OrderRow = z.infer<typeof orderRowSchema>;

export const MIGRATIONS = [
  "CREATE TABLE products (id uuid PRIMARY KEY, sku text UNIQUE, name text, category text, base_price int, currency char(3), stock int, tags text[])",
  "CREATE TABLE orders (id uuid PRIMARY KEY, user_id text, total int, status text, created_at timestamptz DEFAULT now())",
] as const;
`,

  "src/lib/money.ts": `export interface Money {
  amount: number;
  currency: string;
}

export function toMoney(amount: number, currency: string = "USD"): Money {
  return { amount: Math.round(amount), currency };
}

export function addMoney(left: Money, right: Money): Money {
  if (left.currency !== right.currency) {
    throw new Error("Currency mismatch: " + left.currency + " vs " + right.currency);
  }
  return { amount: left.amount + right.amount, currency: left.currency };
}

export function multiplyMoney(money: Money, factor: number): Money {
  return { amount: Math.round(money.amount * factor), currency: money.currency };
}

export function formatMoney(money: Money, locale: string = "en-US"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: money.currency,
  }).format(money.amount / 100);
}

export function assertPositive(money: Money): void {
  if (money.amount < 0) {
    throw new Error("Expected a positive amount, received " + money.amount);
  }
}
`,

  "src/lib/http.ts": `import type { Request, Response, NextFunction } from "express";
import { createLogger } from "./logger";

const log = createLogger("http");

export interface ApiError {
  code: string;
  message: string;
}

export function sendError(response: Response, status: number, code: string, message: string): void {
  log.warn("request failed", { status, code });
  response.status(status).json({ error: { code, message } satisfies ApiError });
}

export function parsePagination(input: Request["query"]): { page: number; pageSize: number } {
  const page = Math.max(1, Number(input.page ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(input.pageSize ?? 20) || 20));
  return { page, pageSize };
}

export function requestLogger(request: Request, _response: Response, next: NextFunction): void {
  log.info(request.method + " " + request.path);
  next();
}

export function asyncHandler(
  handler: (request: Request, response: Response) => Promise<void>,
): (request: Request, response: Response, next: NextFunction) => void {
  return (request, response, next) => {
    handler(request, response).catch(next);
  };
}
`,

  "src/lib/logger.ts": `type Level = "debug" | "info" | "warn" | "error";

const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const MIN_LEVEL: Level = (process.env.LOG_LEVEL as Level) ?? "info";

export function createLogger(scope: string) {
  function emit(level: Level, message: string, meta?: unknown): void {
    if (ORDER[level] < ORDER[MIN_LEVEL]) return;
    const line = "[" + level.toUpperCase() + "] [" + scope + "] " + message;
    if (meta !== undefined) console.log(line, meta);
    else console.log(line);
  }

  return {
    debug: (message: string, meta?: unknown) => emit("debug", message, meta),
    info: (message: string, meta?: unknown) => emit("info", message, meta),
    warn: (message: string, meta?: unknown) => emit("warn", message, meta),
    error: (message: string, meta?: unknown) => emit("error", message, meta),
  };
}
`,

  "src/middleware/auth.ts": `import type { Request, Response, NextFunction } from "express";
import { sendError } from "../lib/http";

export interface AuthenticatedUser {
  id: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      user: AuthenticatedUser;
    }
  }
}

export function requireAuth(request: Request, response: Response, next: NextFunction): void {
  const header = request.header("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    sendError(response, 401, "UNAUTHENTICATED", "Missing bearer token");
    return;
  }

  request.user = decodeToken(token);
  next();
}

export function requireRole(role: string) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!request.user.roles.includes(role)) {
      sendError(response, 403, "FORBIDDEN", "Requires role " + role);
      return;
    }
    next();
  };
}

function decodeToken(token: string): AuthenticatedUser {
  const [id, roles = ""] = Buffer.from(token, "base64").toString("utf8").split(":");
  return { id: id || "anonymous", roles: roles.split(",").filter(Boolean) };
}
`,

  "src/types.ts": `export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  basePrice: number;
  currency: string;
  stock: number;
  tags: string[];
}

export interface ProductQuery {
  page: number;
  pageSize: number;
  category?: string;
  search?: string;
}

export interface CartLine {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: import("./lib/money").Money;
  subtotal: import("./lib/money").Money;
}

export interface CheckoutPayload {
  items: Array<{ productId: string; quantity: number }>;
  region: string;
  expedited?: boolean;
}

export interface OrderLine {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: import("./lib/money").Money;
  subtotal: import("./lib/money").Money;
}

export interface Order {
  id: string;
  userId: string;
  lines: OrderLine[];
  subtotal: import("./lib/money").Money;
  shipping: import("./lib/money").Money;
  tax: import("./lib/money").Money;
  total: import("./lib/money").Money;
  status: "pending" | "paid" | "shipped" | "cancelled";
  createdAt: string;
}

export type Row = Record<string, unknown>;
`,
};

export const NEXUS_COMMERCE_META = {
  id: "nexus-commerce-api",
  name: "nexus-commerce-api",
  description: "Express commerce backend with catalog, cart, checkout and inventory reservations.",
};
