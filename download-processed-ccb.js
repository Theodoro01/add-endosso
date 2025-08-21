#!/usr/bin/env node

const { S3Client, ListObjectsV2Command, GetObjectCommand } = require('@aws-sdk/client-s3');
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

// Função para criar diretório se não existir
async function ensureDirectoryExists(dirPath) {
  try {
    await fs.access(dirPath);
  } catch (error) {
    await fs.mkdir(dirPath, { recursive: true });
    console.log(`📁 Diretório criado: ${dirPath}`);
  }
}

// Função para listar todos os arquivos em processed/CCB/
async function listProcessedFiles() {
  console.log('🔍 Listando arquivos em processed/CCB/...');
  
  try {
    let allFiles = [];
    let continuationToken = null;
    
    do {
      const listCommand = new ListObjectsV2Command({
        Bucket: "ms-fgts-proposal-fgts-prd",
        Prefix: 'processed/CCB/',
        MaxKeys: 1000,
        ...(continuationToken && { ContinuationToken: continuationToken })
      });
      
      const response = await prodS3Client.send(listCommand);
      const pageFiles = response.Contents ? response.Contents.map(obj => obj.Key) : [];
      allFiles = allFiles.concat(pageFiles);
      
      continuationToken = response.NextContinuationToken;
    } while (continuationToken);
    
    console.log(`✅ Encontrados ${allFiles.length} arquivos em processed/CCB/`);
    return allFiles;
  } catch (error) {
    console.error(`❌ Erro ao listar arquivos: ${error.message}`);
    throw error;
  }
}

// Função para baixar um arquivo do S3
async function downloadFile(s3Key, localPath) {
  try {
    const getCommand = new GetObjectCommand({
      Bucket: "ms-fgts-proposal-fgts-prd",
      Key: s3Key
    });
    
    const response = await prodS3Client.send(getCommand);
    const fileStream = response.Body;
    
    // Converter stream para buffer
    const chunks = [];
    for await (const chunk of fileStream) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    
    // Salvar arquivo localmente
    await fs.writeFile(localPath, buffer);
    
    return { success: true, size: buffer.length };
  } catch (error) {
    console.error(`❌ Erro ao baixar ${s3Key}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função principal para baixar pasta processed/CCB/
async function downloadProcessedCCB(outputPath = './downloaded-ccb') {
  console.log('🚀 Iniciando download da pasta processed/CCB/...\n');
  
  try {
    // Criar diretório de saída
    await ensureDirectoryExists(outputPath);
    
    // Listar arquivos no S3
    const s3Files = await listProcessedFiles();
    
    if (s3Files.length === 0) {
      console.log('ℹ️  Nenhum arquivo encontrado em processed/CCB/');
      return { success: true, downloadedFiles: 0, totalSize: 0 };
    }
    
    console.log(`\n📥 Iniciando download de ${s3Files.length} arquivos...\n`);
    
    let downloadedCount = 0;
    let errorCount = 0;
    let totalSize = 0;
    
    // Baixar cada arquivo
    for (let i = 0; i < s3Files.length; i++) {
      const s3Key = s3Files[i];
      const fileName = s3Key.split('/').pop();
      const localFilePath = path.join(outputPath, fileName);
      
      console.log(`📥 Baixando ${i + 1}/${s3Files.length}: ${fileName}`);
      
      const result = await downloadFile(s3Key, localFilePath);
      
      if (result.success) {
        downloadedCount++;
        totalSize += result.size;
        console.log(`   ✅ Baixado: ${fileName} (${(result.size / 1024 / 1024).toFixed(2)} MB)`);
      } else {
        errorCount++;
        console.log(`   ❌ Erro: ${fileName}`);
      }
    }
    
    // Resumo final
    console.log('\n' + '='.repeat(60));
    console.log('🎉 DOWNLOAD CONCLUÍDO!');
    console.log('='.repeat(60));
    console.log(`📊 Resumo:`);
    console.log(`   - Total de arquivos no S3: ${s3Files.length}`);
    console.log(`   - Arquivos baixados com sucesso: ${downloadedCount}`);
    console.log(`   - Erros no download: ${errorCount}`);
    console.log(`   - Tamanho total baixado: ${(totalSize / 1024 / 1024).toFixed(2)} MB`);
    console.log(`   - Pasta de destino: ${outputPath}`);
    
    if (downloadedCount > 0) {
      console.log(`\n✅ Download realizado com sucesso!`);
      console.log(`   📁 Arquivos salvos em: ${outputPath}`);
      console.log(`   📄 Total de arquivos: ${downloadedCount}`);
    }
    
    if (errorCount > 0) {
      console.log(`\n⚠️  ${errorCount} arquivos não puderam ser baixados.`);
      console.log('   Verifique os logs acima para mais detalhes.');
    }
    
    return {
      success: true,
      totalFiles: s3Files.length,
      downloadedFiles: downloadedCount,
      errorCount: errorCount,
      totalSize: totalSize,
      outputPath: outputPath
    };
    
  } catch (error) {
    console.error('\n💥 Erro durante o download:', error.message);
    return { success: false, error: error.message };
  }
}

// Configuração do CLI
program
  .name('download-processed-ccb')
  .description('Script para baixar pasta processed/CCB/ do S3 de produção')
  .version('1.0.0');

program
  .option('-o, --output-path <path>', 'Pasta de destino para os arquivos baixados (padrão: ./downloaded-ccb)', './downloaded-ccb')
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
  
  // Executar download
  const result = await downloadProcessedCCB(options.outputPath);
  
  if (!result.success) {
    console.error('💥 Falha no download:', result.error);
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
  downloadProcessedCCB,
  listProcessedFiles
};
