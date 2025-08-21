#!/usr/bin/env node

const { S3Client, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const { program } = require('commander');
const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

// Configuração do cliente S3 de produção
const prodS3Client = new S3Client({
  region: process.env.PROD_AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.PROD_AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.PROD_AWS_SECRET_ACCESS_KEY,
    sessionToken: process.env.PROD_AWS_SESSION_TOKEN,
  }
});

// Função para salvar dados em CSV
async function saveToCSV(data, filename) {
  try {
    const csvHeader = 'folder_name,file_name,document_number,reservation_id,status,timestamp\n';
    const csvContent = data.map(item => {
      return `${item.folderName},${item.fileName},${item.documentNumber},${item.reservationId},${item.status},${item.timestamp}`;
    }).join('\n');
    
    const fullCsv = csvHeader + csvContent;
    await fs.writeFile(filename, fullCsv, 'utf8');
    
    console.log(`📄 ${data.length} registros salvos em: ${filename}`);
    return { success: true, filePath: filename, count: data.length };
  } catch (error) {
    console.error(`❌ Erro ao salvar ${filename}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função para listar pastas no diretório local
async function listLocalFolders(localPath) {
  console.log(`📋 Listando pastas no diretório local: ${localPath}`);
  
  try {
    const items = await fs.readdir(localPath, { withFileTypes: true });
    const folders = items
      .filter(item => item.isDirectory())
      .map(folder => folder.name);
    
    console.log(`✅ Encontradas ${folders.length} pastas`);
    return folders;
  } catch (error) {
    console.error(`❌ Erro ao listar pastas: ${error.message}`);
    throw error;
  }
}

// Função para listar arquivos em uma pasta local
async function listFilesInLocalFolder(folderPath) {
  try {
    const items = await fs.readdir(folderPath, { withFileTypes: true });
    const files = items
      .filter(item => item.isFile())
      .map(file => file.name);

    if (files.includes('.DS_Store')) {
      files.splice(files.indexOf('.DS_Store'), 1);
    }

    return files;
  } catch (error) {
    console.error(`❌ Erro ao listar arquivos da pasta ${folderPath}: ${error.message}`);
    throw error;
  }
}

// Função para obter arquivos processados do S3
async function getProcessedFilesFromS3() {
  console.log('🔍 Buscando arquivos processados no S3...');
  
  try {
    let allProcessedFiles = [];
    let continuationToken = null;
    
    do {
      const processedCommand = new ListObjectsV2Command({
        Bucket: "ms-fgts-proposal-fgts-prd",
        Prefix: 'processed/CCB/',
        MaxKeys: 1000,
        ...(continuationToken && { ContinuationToken: continuationToken })
      });
      
      const processedResponse = await prodS3Client.send(processedCommand);
      const pageFiles = processedResponse.Contents ? processedResponse.Contents.map(obj => obj.Key) : [];
      allProcessedFiles = allProcessedFiles.concat(pageFiles);
      
      continuationToken = processedResponse.NextContinuationToken;
    } while (continuationToken);
    
    console.log(`✅ Encontrados ${allProcessedFiles.length} arquivos processados no S3`);
    
    // Extrair números de documento dos arquivos processados
    const processedDocNumbers = allProcessedFiles.map(key => {
      const fileName = key.split('/').pop();
      const parts = fileName.split('_');
      return parts[0]; // Primeira parte é o número do documento
    });
    
    return processedDocNumbers;
  } catch (error) {
    console.error(`❌ Erro ao buscar arquivos processados: ${error.message}`);
    return [];
  }
}

// Função principal para verificar status
async function checkProcessedStatus(localPath) {
  console.log('🚀 Iniciando verificação de status de processamento...\n');
  
  try {
    // Verificar se o diretório local existe
    try {
      await fs.access(localPath);
    } catch (error) {
      throw new Error(`Diretório local não encontrado: ${localPath}`);
    }
    
    // Listar todas as pastas locais
    const folders = await listLocalFolders(localPath);
    
    if (folders.length === 0) {
      console.log('ℹ️  Nenhuma pasta encontrada para verificar');
      return;
    }
    
    // Obter arquivos processados do S3
    const processedDocNumbers = await getProcessedFilesFromS3();
    
    const processedFiles = [];
    const stuckFiles = [];
    
    console.log('\n🔍 Verificando arquivos em cada pasta...\n');
    
    // Verificar cada pasta
    for (let i = 0; i < folders.length; i++) {
      const folderName = folders[i];
      const folderPath = path.join(localPath, folderName);
      
      console.log(`📁 Verificando pasta ${i + 1}/${folders.length}: ${folderName}`);
      
      try {
        // Listar arquivos na pasta
        const files = await listFilesInLocalFolder(folderPath);
        
        if (files.length === 0) {
          console.log(`   ℹ️  Pasta vazia`);
          continue;
        }
        
        console.log(`   📄 ${files.length} arquivos encontrados`);
        
        // Verificar cada arquivo
        for (const fileName of files) {
          // Extrair número do documento
          const parts = fileName.split('_');
          const docNumber = parts[0];
          const reservationId = parts[2] ? parts[2].replace('.pdf', '') : '';
          
          const fileInfo = {
            folderName: folderName,
            fileName: fileName,
            documentNumber: docNumber,
            reservationId: reservationId,
            timestamp: new Date().toISOString()
          };
          
          // Verificar se foi processado
          if (processedDocNumbers.includes(docNumber)) {
            fileInfo.status = 'processed';
            processedFiles.push(fileInfo);
            console.log(`   ✅ ${fileName} (${docNumber}) - PROCESSADO`);
          } else {
            fileInfo.status = 'stuck';
            stuckFiles.push(fileInfo);
            console.log(`   ❌ ${fileName} (${docNumber}) - TRAVADO`);
          }
        }
        
      } catch (error) {
        console.error(`   ❌ Erro ao verificar pasta ${folderName}: ${error.message}`);
      }
    }
    
    // Salvar resultados em CSV
    console.log('\n📄 Salvando resultados em CSV...\n');
    
    if (processedFiles.length > 0) {
      const processedResult = await saveToCSV(processedFiles, 'processed-files.csv');
      if (processedResult.success) {
        console.log(`✅ Arquivos processados salvos: ${processedResult.filePath}`);
      }
    }
    
    if (stuckFiles.length > 0) {
      const stuckResult = await saveToCSV(stuckFiles, 'stuck-files.csv');
      if (stuckResult.success) {
        console.log(`✅ Arquivos travados salvos: ${stuckResult.filePath}`);
      }
    }
    
    // Resumo final
    console.log('\n' + '='.repeat(60));
    console.log('🎉 VERIFICAÇÃO CONCLUÍDA!');
    console.log('='.repeat(60));
    console.log(`📊 Resumo:`);
    console.log(`   - Total de pastas verificadas: ${folders.length}`);
    console.log(`   - Arquivos processados: ${processedFiles.length}`);
    console.log(`   - Arquivos travados: ${stuckFiles.length}`);
    
    if (processedFiles.length > 0) {
      console.log(`\n✅ Arquivos processados (${processedFiles.length}):`);
      console.log(`   📄 Detalhes salvos em: processed-files.csv`);
    }
    
    if (stuckFiles.length > 0) {
      console.log(`\n🚨 Arquivos travados (${stuckFiles.length}):`);
      console.log(`   📄 Detalhes salvos em: stuck-files.csv`);
      console.log(`   📋 Primeiros 5 arquivos travados:`);
      stuckFiles.slice(0, 5).forEach(file => {
        console.log(`      - ${file.fileName} (${file.documentNumber})`);
      });
      if (stuckFiles.length > 5) {
        console.log(`      ... e mais ${stuckFiles.length - 5} arquivos`);
      }
    }
    
    return {
      processedFiles: processedFiles.length,
      stuckFiles: stuckFiles.length,
      totalFolders: folders.length
    };
    
  } catch (error) {
    console.error('\n💥 Erro durante a verificação:', error.message);
    throw error;
  }
}

// Configuração do CLI
program
  .name('check-processed-status')
  .description('Script para verificar status de processamento dos arquivos')
  .version('1.0.0');

program
  .option('-l, --local-path <path>', 'Caminho da pasta local com as CCBs')
  .parse();

const options = program.opts();

// Função principal
async function main() {
  // Validar variáveis de ambiente
  const requiredEnvVars = [
    'PROD_AWS_ACCESS_KEY_ID',
    'PROD_AWS_SECRET_ACCESS_KEY',
    'PROD_AWS_SESSION_TOKEN'
  ];
  
  const missingEnvVars = requiredEnvVars.filter(varName => !process.env[varName]);
  
  if (missingEnvVars.length > 0) {
    console.error('❌ Variáveis de ambiente obrigatórias não encontradas:');
    missingEnvVars.forEach(varName => console.error(`   - ${varName}`));
    console.error('\nPor favor, configure as variáveis no arquivo .env');
    process.exit(1);
  }
  
  // Validar parâmetros obrigatórios
  if (!options.localPath) {
    console.error('❌ Parâmetro obrigatório não fornecido');
    console.error('Uso: node check-processed-status.js --local-path <path>');
    process.exit(1);
  }
  
  // Executar verificação
  await checkProcessedStatus(options.localPath);
}

// Executar o script
if (require.main === module) {
  main().catch(error => {
    console.error('💥 Erro fatal:', error.message);
    process.exit(1);
  });
}

module.exports = {
  checkProcessedStatus,
  getProcessedFilesFromS3
};
