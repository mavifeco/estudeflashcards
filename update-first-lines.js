#!/usr/bin/env node
/**
 * Atualiza a primeira linha de cada arquivo para seguir o padrão:
 *   <nome-do-arquivo> (primeira linha: <descrição em português>)
 * 
 * A descrição é gerada de forma automática com base na localização e
 * extensão do arquivo. Caso a descrição automática não seja suficiente,
 * você pode editar manualmente o objeto `manualDescriptions` abaixo.
 */

const fs = require('fs');
const path = require('path');

// Pasta raiz do workspace
const ROOT = process.argv[2] || '';

// Mapeamento manual de descrições (opcional, para arquivos que precisam de
// um texto mais específico)
const manualDescriptions = {
  // Exemplo:
  // 'functions/api/explain.js': 'API que gera explicações detalhadas',
  // 'src/App.jsx': 'Componente raiz da aplicação React',
  // 'index.html': 'Estrutura HTML principal da aplicação',
  // 'package.json': 'Manifesto de dependências do projeto',
  // 'README.md': 'Documentação do usuário final',
  // 'README-DEV.md': 'Documentação para desenvolvedores',
  // 'vite.config.js': 'Configuração do Vite',
  // 'eslint.config.js': 'Configuração de linting do ESLint',
  // 'public/manifest.json': 'Manifesto da aplicação Web',
  // 'public/sw.js': 'Service worker para cache offline',
  // 'public/privacidade.html': 'Página de privacidade',
  // 'public/termos.html': 'Página de termos de uso',
  // '_lib/ai-metrics.js': 'Módulo de métricas de IA',
  // '_lib/billing.js': 'Módulo de billing',
  // etc.
};

/**
 * Obtém uma descrição automática para o arquivo.
 * @param {string} relativePath caminho relativo ao diretório raiz
 * @returns {string} descrição em português
 */
function getAutoDescription(relativePath) {
  const lower = relativePath.toLowerCase();

  // Diretórios principais
  if (/^src[/\\]/.test(relativePath)) return 'código-fonte React';
  if (/^functions[/\\]/.test(relativePath)) return 'código de API/servidor';
  if (/^scripts[/\\]/.test(relativePath)) return 'script utilitário';
  if (/^public[/\\]/.test(relativePath)) return 'arquivo estático ou asset';
  if (/^docs[/\\]/.test(relativePath)) return 'documentação';
  if (/.env/.test(relativePath)) return 'variáveis de ambiente';
  if (/.gitignore/.test(relativePath)) return 'regras de ignorar arquivos';
  if (/.prettierrc/.test(relativePath)) return 'configuração do Prettier';
  if (/^package\.json$/.test(relativePath)) return 'manifesto de dependências';
  if (/^README\.md$/.test(relativePath)) return 'documentação do usuário';
  if (/^README-DEV\.md$/.test(relativePath)) return 'documentação para desenvolvedores';
  if (/^vite\.config\.js$/.test(relativePath)) return 'configuração do Vite';
  if (/^eslint\.config\.js$/.test(relativePath)) return 'configuração de linting';
  if (/^manifest\.json$/.test(relativePath)) return 'manifesto da aplicação';
  if (/^sw\.js$/.test(relativePath)) return 'service worker de cache';
  if (/^privacidade\.html$/.test(relativePath)) return 'página de privacidade';
  if (/^termos\.html$/.test(relativePath)) return 'página de termos de uso';

  // Extensões específicas
  const ext = path.extname(relativePath).toLowerCase();
  if (ext === '.js' || ext === '.jsx') return 'código JavaScript/React';
  if (ext === '.json') return 'arquivo de configuração JSON';
  if (ext === '.css') return 'arquivo de estilo CSS';
  if (ext === '.html') return 'página HTML';
  if (ext === '.mjs') return 'script ECMAScript module';

  return 'arquivo do projeto';
}

/**
 * Constrói a nova primeira linha.
 * @param {string} filePath caminho absoluto do arquivo
 * @returns {string} nova primeira linha pronta para ser escrita
 */
function buildNewFirstLine(filePath) {
  const absoluteName = path.basename(filePath);
  const relativePath = path.relative(ROOT, filePath);
  const description = manualDescriptions[relativePath] || getAutoDescription(relativePath);
  return `${absoluteName} (primeira linha: ${description})`;
}

/**
 * Atualiza o arquivo, substituindo a primeira linha pela nova descrição.
 * @param {string} filePath caminho absoluto do arquivo
 */
function updateFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const newFirstLine = buildNewFirstLine(filePath);
  lines[0] = newFirstLine;
  const newContent = lines.join('\n');
  fs.writeFileSync(filePath, newContent, 'utf8');
  console.log(`✔ Atualizada: ${filePath}`);
}

/**
 * Percorre recursivamente o diretório raiz e processa arquivos com
 * extensões suportadas.
 */
function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (ext === '.js' || ext === '.jsx' || ext === '.json' || ext === '.md' ||
          ext === '.css' || ext === '.html' || ext === '.mjs' || ext === '.svg') {
        updateFile(fullPath);
      }
    }
  }
}

// Execução
if (require.main === module) {
  walk(ROOT);
}