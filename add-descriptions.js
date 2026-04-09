#!/usr/bin/env node
/**
 * Add a description comment to the first line of each source code file.
 * 
 * Description format: // <filePath> - purpose: <brief description>
 * 
 * Brief description is derived from file location:
 *   - src/ → "React source file"
 *   - functions/ → "API function"
 *   - scripts/ → "Utility script"
 *   - config files (e.g., .env, .gitignore) → "Configuration file"
 *   - README files → "Documentation"
 *   - Others → "Project file"
 */
const fs = require('fs');
const path = require('path');

const workspaceRoot = process.argv[2] || 'C:\\Users\\Marcos\\Projetos\\Cloudflare Pages\\estudeflashcards';
const extensions = ['.js', '.jsx', '.json', '.md', '.css', '.html'];

function getDescription(filePath) {
  const relativePath = path.relative(workspaceRoot, filePath);
  const lowerPath = relativePath.toLowerCase();
  
  if (/src[/\\]/.test(relativePath)) return 'React source file';
  if (/functions[/\\]/.test(relativePath)) return 'API function';
  if (/scripts[/\\]/.test(relativePath)) return 'Utility script';
  if (/.env/.test(relativePath)) return 'Environment configuration';
  if (/.gitignore/.test(relativePath)) return 'Git ignore rules';
  if (/.prettierrc/.test(relativePath)) return 'Prettier configuration';
  if (/README/.test(relativePath)) return 'Project documentation';
  if (/package\.json/.test(relativePath)) return 'Package manifest';
  if (/vite\.config\.js/.test(relativePath)) return 'Vite configuration';
  
  return 'Project file';
}

function addDescriptionComment(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const firstLine = content.split('\n')[0];
  const rest = content.split('\n').slice(1).join('\n');
  const description = getDescription(filePath);
  const comment = `// ${filePath} - purpose: ${description}\n`;
  const newContent = comment + (firstLine ? firstLine + '\n' : '') + rest;
  fs.writeFileSync(filePath, newContent, 'utf8');
  console.log(`Added description to ${filePath}`);
}

fs.readdirSync(workspaceRoot, { withFileTypes: true }).forEach(item => {
  if (item.isDirectory()) {
    const fullPath = path.join(workspaceRoot, item.name);
    if (extensions.includes(path.extname(fullPath).toLowerCase())) {
      addDescriptionComment(fullPath);
    } else {
      fs.readdirSync(fullPath, { withFileTypes: true }).forEach(file => {
        const filePath = path.join(fullPath, file.name);
        if (file.isFile() && extensions.includes(path.extname(filePath).toLowerCase())) {
          addDescriptionComment(filePath);
        }
      });
    }
  } else if (item.isFile() && extensions.includes(path.extname(item.name).toLowerCase())) {
    addDescriptionComment(path.join(workspaceRoot, item.name));
  }
});