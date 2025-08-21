#!/usr/bin/env node

const fs = require('fs').promises;
const path = require('path');
const { program } = require('commander');
require('dotenv').config();

// Função para criar diretório se não existir
async function ensureDirectoryExists(dirPath) {
  try {
    await fs.access(dirPath);
  } catch (error) {
    await fs.mkdir(dirPath, { recursive: true });
    console.log(`📁 Diretório criado: ${dirPath}`);
  }
}

// Função para ler CSV
async function readCSV(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    const lines = content.split('\n').filter(line => line.trim());
    const headers = lines[0].split(',');
    
    const data = [];
    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',');
      const row = {};
      headers.forEach((header, index) => {
        row[header.trim()] = values[index] ? values[index].trim() : '';
      });
      data.push(row);
    }
    
    return data;
  } catch (error) {
    console.error(`❌ Erro ao ler CSV ${filePath}: ${error.message}`);
    return [];
  }
}

// Função para copiar arquivo
async function copyFile(sourcePath, destPath) {
  try {
    await fs.copyFile(sourcePath, destPath);
    return { success: true };
  } catch (error) {
    console.error(`❌ Erro ao copiar ${sourcePath}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função principal para organizar arquivos travados
async function organizeStuckFiles(localPath, outputPath = './stuck-files-organized') {
  console.log('🚀 Iniciando organização dos arquivos travados...\n');
  
  try {
    // Verificar se o arquivo stuck-files.csv existe
    const stuckFilesPath = path.join(process.cwd(), 'stuck-files.csv');
    try {
      await fs.access(stuckFilesPath);
    } catch (error) {
      throw new Error('Arquivo stuck-files.csv não encontrado. Execute primeiro o check-processed-status.js');
    }
    
    // Ler arquivo CSV
    console.log('📄 Lendo arquivo stuck-files.csv...');
    const stuckFiles = await readCSV(stuckFilesPath);
    
    if (stuckFiles.length === 0) {
      console.log('ℹ️  Nenhum arquivo travado encontrado no CSV');
      return { success: true, organizedFiles: 0 };
    }
    
    console.log(`✅ Encontrados ${stuckFiles.length} arquivos travados no CSV`);
    
    // Criar diretório de saída
    await ensureDirectoryExists(outputPath);
    
    // Agrupar arquivos por pasta
    const filesByFolder = {};
    stuckFiles.forEach(file => {
      const folderName = file.folder_name.trim(); // Remover espaços extras
      if (!filesByFolder[folderName]) {
        filesByFolder[folderName] = [];
      }
      filesByFolder[folderName].push(file);
    });
    
    console.log(`\n📁 Organizando arquivos em ${Object.keys(filesByFolder).length} pastas...\n`);
    
    let totalCopied = 0;
    let totalErrors = 0;
    
    // Processar cada pasta
    for (const [folderName, files] of Object.entries(filesByFolder)) {
      const sourceFolderPath = path.join(localPath, folderName);
      const destFolderPath = path.join(outputPath, folderName);
      
      console.log(`📁 Processando pasta: ${folderName} (${files.length} arquivos)`);
      
      // Verificar se a pasta de origem existe (com espaço no início)
      let actualSourcePath = sourceFolderPath;
      try {
        await fs.access(sourceFolderPath);
      } catch (error) {
        // Tentar com espaço no início do nome da pasta
        actualSourcePath = path.join(localPath, ` ${folderName}`);
        try {
          await fs.access(actualSourcePath);
        } catch (error2) {
          console.log(`   ⚠️  Pasta de origem não encontrada: ${sourceFolderPath} ou ${actualSourcePath}`);
          continue;
        }
      }
      
      // Criar pasta de destino
      await ensureDirectoryExists(destFolderPath);
      
      let folderCopied = 0;
      let folderErrors = 0;
      
      // Copiar cada arquivo
      for (const file of files) {
        const sourceFilePath = path.join(actualSourcePath, file.file_name);
        const destFilePath = path.join(destFolderPath, file.file_name);
        
        const result = await copyFile(sourceFilePath, destFilePath);
        
        if (result.success) {
          folderCopied++;
          totalCopied++;
        } else {
          folderErrors++;
          totalErrors++;
        }
      }
      
      console.log(`   ✅ ${folderCopied} arquivos copiados, ${folderErrors} erros`);
    }
    
    // Criar arquivo de resumo
    const summaryPath = path.join(outputPath, 'summary.txt');
    const summaryContent = `Organização de Arquivos Travados
Data: ${new Date().toLocaleString('pt-BR')}

Resumo:
- Total de arquivos travados: ${stuckFiles.length}
- Arquivos copiados com sucesso: ${totalCopied}
- Erros na cópia: ${totalErrors}
- Pastas organizadas: ${Object.keys(filesByFolder).length}

Pastas criadas:
${Object.keys(filesByFolder).map(folder => `- ${folder} (${filesByFolder[folder].length} arquivos)`).join('\n')}

Para reprocessar, execute:
node transfer-ccb-local.js --local-path "${outputPath}" --prod-bucket ms-fgts-proposal-fgts-prd
`;
    
    await fs.writeFile(summaryPath, summaryContent, 'utf8');
    
    // Resumo final
    console.log('\n' + '='.repeat(60));
    console.log('🎉 ORGANIZAÇÃO CONCLUÍDA!');
    console.log('='.repeat(60));
    console.log(`📊 Resumo:`);
    console.log(`   - Total de arquivos travados: ${stuckFiles.length}`);
    console.log(`   - Arquivos copiados com sucesso: ${totalCopied}`);
    console.log(`   - Erros na cópia: ${totalErrors}`);
    console.log(`   - Pastas organizadas: ${Object.keys(filesByFolder).length}`);
    console.log(`   - Pasta de destino: ${outputPath}`);
    
    if (totalCopied > 0) {
      console.log(`\n✅ Organização realizada com sucesso!`);
      console.log(`   📁 Arquivos organizados em: ${outputPath}`);
      console.log(`   📄 Resumo salvo em: ${path.join(outputPath, 'summary.txt')}`);
      console.log(`\n🚀 Para reprocessar, execute:`);
      console.log(`   node transfer-ccb-local.js --local-path "${outputPath}" --prod-bucket ms-fgts-proposal-fgts-prd`);
    }
    
    if (totalErrors > 0) {
      console.log(`\n⚠️  ${totalErrors} arquivos não puderam ser copiados.`);
      console.log('   Verifique os logs acima para mais detalhes.');
    }
    
    return {
      success: true,
      totalFiles: stuckFiles.length,
      copiedFiles: totalCopied,
      errorCount: totalErrors,
      organizedFolders: Object.keys(filesByFolder).length,
      outputPath: outputPath
    };
    
  } catch (error) {
    console.error('\n💥 Erro durante a organização:', error.message);
    return { success: false, error: error.message };
  }
}

// Configuração do CLI
program
  .name('organize-stuck-files')
  .description('Script para organizar arquivos travados em pastas para reprocessamento')
  .version('1.0.0');

program
  .option('-l, --local-path <path>', 'Caminho da pasta local com as CCBs originais')
  .option('-o, --output-path <path>', 'Pasta de destino para os arquivos organizados (padrão: ./stuck-files-organized)', './stuck-files-organized')
  .parse();

const options = program.opts();

// Função principal
async function main() {
  // Validar parâmetros obrigatórios
  if (!options.localPath) {
    console.error('❌ Parâmetro obrigatório não fornecido');
    console.error('Uso: node organize-stuck-files.js --local-path <path> [--output-path <path>]');
    process.exit(1);
  }
  
  // Executar organização
  const result = await organizeStuckFiles(options.localPath, options.outputPath);
  
  if (!result.success) {
    console.error('💥 Falha na organização:', result.error);
    process.exit(1);
  }
}

// Executar o script
if (require.main === module) {
  main().catch(error => {
    console.error('💥 Erro fatal:', error.message);
    process.exit(1);
  });
}

module.exports = {
  organizeStuckFiles,
  readCSV
};
