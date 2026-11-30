import ts from "typescript";
import type { AnalysisResult, SourceFileInput, SymbolKind } from "@/lib/types";
import { buildAnalysis, type RawFile, type RawImport, type RawSymbol } from "@/lib/analyzerCore";

function scriptKindFor(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (path.endsWith(".js")) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return modifiers?.some((modifier) => modifier.kind === kind) ?? false;
}

function isExported(node: ts.Node): boolean {
  return hasModifier(node, ts.SyntaxKind.ExportKeyword) || hasModifier(node, ts.SyntaxKind.DefaultKeyword);
}

function lineOf(sourceFile: ts.SourceFile, position: number): number {
  return sourceFile.getLineAndCharacterOfPosition(position).line + 1;
}

function signatureOf(node: ts.Node, sourceFile: ts.SourceFile): string {
  const text = node.getText(sourceFile).split(/\r?\n/)[0]?.trim() ?? "";
  return text.length > 150 ? `${text.slice(0, 147)}...` : text;
}

function collectImportNames(node: ts.ImportDeclaration | ts.ExportDeclaration): string[] {
  if (ts.isExportDeclaration(node)) {
    if (!node.exportClause) return [];
    if (ts.isNamedExports(node.exportClause)) {
      return node.exportClause.elements.map((element) => element.name.text);
    }
    return [node.exportClause.name.text];
  }

  const clause = node.importClause;
  if (!clause) return [];
  const names: string[] = [];
  if (clause.name) names.push(clause.name.text);
  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      names.push("*" + clause.namedBindings.name.text);
    } else {
      clause.namedBindings.elements.forEach((element) => names.push(element.name.text));
    }
  }
  return names;
}

function extractSymbolsFromStatement(
  statement: ts.Statement,
  sourceFile: ts.SourceFile,
): RawSymbol[] {
  const symbols: RawSymbol[] = [];

  const push = (name: string, kind: SymbolKind, node: ts.Node): void => {
    symbols.push({
      name,
      kind,
      startLine: lineOf(sourceFile, node.getStart(sourceFile)),
      endLine: lineOf(sourceFile, node.getEnd()),
      signature: signatureOf(node, sourceFile),
      exported: isExported(node),
    });
  };

  if (ts.isFunctionDeclaration(statement) && statement.name) {
    push(statement.name.text, "function", statement);
  } else if (ts.isClassDeclaration(statement) && statement.name) {
    push(statement.name.text, "class", statement);
  } else if (ts.isInterfaceDeclaration(statement)) {
    push(statement.name.text, "interface", statement);
  } else if (ts.isTypeAliasDeclaration(statement)) {
    push(statement.name.text, "type", statement);
  } else if (ts.isEnumDeclaration(statement)) {
    push(statement.name.text, "enum", statement);
  } else if (ts.isVariableStatement(statement)) {
    statement.declarationList.declarations.forEach((declaration) => {
      if (!ts.isIdentifier(declaration.name)) return;
      const initializer = declaration.initializer;
      const isArrow = initializer !== undefined && ts.isArrowFunction(initializer);
      push(declaration.name.text, isArrow ? "arrow-function" : "const", declaration);
    });
  } else if (ts.isExportDeclaration(statement)) {
    if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      statement.exportClause.elements.forEach((element) => {
        if (!statement.moduleSpecifier) {
          symbols.push({
            name: element.name.text,
            kind: "const",
            startLine: lineOf(sourceFile, element.getStart(sourceFile)),
            endLine: lineOf(sourceFile, element.getEnd()),
            signature: `re-export { ${element.name.text} }`,
            exported: true,
          });
        }
      });
    }
  }

  return symbols;
}

export function analyzeWithTypeScript(
  inputs: SourceFileInput[],
  projectName: string,
): AnalysisResult {
  const startedAt = Date.now();
  const rawFiles: RawFile[] = [];
  const seenPaths = new Set<string>();

  for (const input of inputs) {
    if (seenPaths.has(input.path)) continue;
    seenPaths.add(input.path);

    const imports: RawImport[] = [];
    const symbols: RawSymbol[] = [];
    const exportedNames = new Set<string>();

    const sourceFile = ts.createSourceFile(
      input.path,
      input.content,
      ts.ScriptTarget.Latest,
      true,
      scriptKindFor(input.path),
    );

    for (const statement of sourceFile.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        imports.push({
          source: statement.moduleSpecifier.text,
          importedNames: collectImportNames(statement),
          isTypeOnly: statement.importClause?.isTypeOnly ?? false,
          line: lineOf(sourceFile, statement.getStart(sourceFile)),
        });
      } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
        imports.push({
          source: statement.moduleSpecifier.text,
          importedNames: collectImportNames(statement),
          isTypeOnly: statement.isTypeOnly,
          line: lineOf(sourceFile, statement.getStart(sourceFile)),
        });
      } else if (ts.isExportAssignment(statement)) {
        exportedNames.add("default");
      }

      const statementSymbols = extractSymbolsFromStatement(statement, sourceFile);
      symbols.push(...statementSymbols);
      statementSymbols.filter((symbol) => symbol.exported).forEach((symbol) => exportedNames.add(symbol.name));

      if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        statement.exportClause.elements.forEach((element) => exportedNames.add(element.name.text));
      }
      if (hasModifier(statement, ts.SyntaxKind.ExportKeyword) || hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) {
        if (ts.isVariableStatement(statement)) {
          statement.declarationList.declarations.forEach((declaration) => {
            if (ts.isIdentifier(declaration.name)) exportedNames.add(declaration.name.text);
          });
        }
      }
    }

    rawFiles.push({
      path: input.path,
      content: input.content,
      imports,
      symbols,
      exports: Array.from(exportedNames).sort(),
    });
  }

  return buildAnalysis(rawFiles, {
    projectName,
    parser: "typescript-compiler-api",
    indexingTimeMs: Date.now() - startedAt,
  });
}
