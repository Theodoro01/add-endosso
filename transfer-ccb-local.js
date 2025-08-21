#!/usr/bin/env node

const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { program } = require('commander');
const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

// Configuração de batch size para evitar sobrecarga da Lambda
const BATCH_SIZE = 600;

// Configuração do cliente S3 de produção
const prodS3Client = new S3Client({
  region: process.env.PROD_AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.PROD_AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.PROD_AWS_SECRET_ACCESS_KEY,
    sessionToken: process.env.PROD_AWS_SESSION_TOKEN,
  }
});

// Função para salvar arquivos travados em CSV
async function saveStuckFilesToCSV(stuckFiles, outputPath = 'stuck-files.csv') {
  try {
    const csvHeader = 'folder_name,file_name,document_number,reservation_id,status,timestamp\n';
    const csvContent = stuckFiles.map(file => {
      return `${file.folderName},${file.fileName},${file.documentNumber},${file.reservationId},stuck,${new Date().toISOString()}`;
    }).join('\n');
    
    const fullCsv = csvHeader + csvContent;
    await fs.writeFile(outputPath, fullCsv, 'utf8');
    
    console.log(`📄 Arquivos travados salvos em: ${outputPath}`);
    console.log(`📊 Total de arquivos travados: ${stuckFiles.length}`);
    
    return { success: true, filePath: outputPath, count: stuckFiles.length };
  } catch (error) {
    console.error(`❌ Erro ao salvar CSV: ${error.message}`);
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

// Função para obter o tipo MIME de um arquivo
function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  const mimeTypes = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.json': 'application/json',
    '.xml': 'application/xml',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.zip': 'application/zip',
    '.rar': 'application/x-rar-compressed'
  };
  
  return mimeTypes[ext] || 'application/octet-stream';
}

// Função para transferir uma pasta local para o S3
async function transferLocalFolder(localPath, folderName, prodBucket, s3Prefix = '') {
  const folderPath = path.join(localPath, folderName);
  // Salvar diretamente em endossoContracts/CCB/ sem incluir o nome da pasta original
  const s3FolderPrefix = 'CCB/';
  
  console.log(`\n🔄 Transferindo pasta local: ${folderName}`);
  console.log(`   📁 Caminho local: ${folderPath}`);
  console.log(`   ☁️  Destino S3: s3://${prodBucket}/endossoContracts/${s3FolderPrefix}`);
  
  try {
    // Listar arquivos na pasta local
    const files = await listFilesInLocalFolder(folderPath);
    

    if (files.length === 0) {
      console.log(`ℹ️  Pasta ${folderName} está vazia`);
      return { success: true, filesTransferred: 0 };
    }

    console.log(files);
    
    console.log(`📁 Encontrados ${files.length} arquivos na pasta local`);
    
    // VALIDAÇÃO: Verificar se não excede o limite de 600 arquivos
    if (files.length > BATCH_SIZE) {
      throw new Error(`❌ LIMITE EXCEDIDO: A pasta ${folderName} tem ${files.length} arquivos, mas o limite é ${BATCH_SIZE}. Isso pode sobrecarregar a Lambda!`);
    }
    
    let transferredCount = 0;
    let skippedCount = 0;
    let totalSize = 0;
    const uploadedFiles = [];
    const failedFiles = [];
    
    // Transferir cada arquivo
    for (let i = 0; i < files.length; i++) {
      const fileName = files[i];
      try {
        const filePath = path.join(folderPath, fileName);
        
        console.log(`  📥 [${i + 1}/${files.length}] Transferindo: ${fileName}`);
        
        // Ler arquivo local
        const fileBuffer = await fs.readFile(filePath);
        const fileStats = await fs.stat(filePath);
        totalSize += fileStats.size;
        
        // Determinar tipo MIME
        const contentType = getMimeType(fileName);
        
        // Verificar se o arquivo já existe no S3 antes de fazer upload
        const s3Key = `endossoContracts/CCB/${fileName}`;
        
        try {
          const headCommand = new HeadObjectCommand({
            Bucket: "ms-fgts-proposal-fgts-prd",
            Key: s3Key
          });
          
          await prodS3Client.send(headCommand);
          
          // Arquivo já existe
          console.log(`  ⚠️  [${i + 1}/${files.length}] Arquivo já existe no S3: ${fileName} (pulando...)`);
          skippedCount++;
          continue;
          
        } catch (error) {
          if (error.name === 'NotFound') {
            // Arquivo não existe, pode fazer upload
            console.log(`  📥 [${i + 1}/${files.length}] Arquivo não existe no S3: ${fileName} (fazendo upload...)`);
          } else {
            // Outro erro, logar e continuar
            console.log(`  ⚠️  [${i + 1}/${files.length}] Erro ao verificar arquivo ${fileName}: ${error.message} (tentando upload...)`);
          }
        }
        
        // Upload para S3
        const uploadCommand = new PutObjectCommand({
          Bucket: "ms-fgts-proposal-fgts-prd",
          Key: s3Key,
          Body: fileBuffer,
          ContentType: contentType,
          Metadata: {
            'original-filename': fileName,
            'original-folder': folderName,
            'local-path': folderPath,
            'upload-timestamp': new Date().toISOString()
          }
        });
        
        await prodS3Client.send(uploadCommand);
        transferredCount++;
        uploadedFiles.push(fileName);
        
        console.log(`  ✅ [${i + 1}/${files.length}] Transferido: ${fileName} (${fileStats.size} bytes) -> ${s3Key}`);
        
      } catch (error) {
        console.error(`  ❌ [${i + 1}/${files.length}] Erro ao transferir ${fileName}: ${error.message}`);
        failedFiles.push({
          fileName: fileName,
          error: error.message
        });
      }
    }
    
    console.log(`\n✅ Pasta ${folderName} transferida com sucesso!`);
    console.log(`   - Arquivos transferidos: ${transferredCount}`);
    console.log(`   - Arquivos pulados (já existiam): ${skippedCount}`);
    console.log(`   - Arquivos com erro: ${failedFiles.length}`);
    console.log(`   - Tamanho total: ${totalSize} bytes`);
    console.log(`   - Prefixo S3: ${s3FolderPrefix}`);
    
    return { 
      success: true, 
      filesTransferred: transferredCount, 
      totalSize,
      s3Prefix: s3FolderPrefix,
      uploadedFiles,
      failedFiles
    };
    
  } catch (error) {
    console.error(`❌ Erro ao transferir pasta ${folderName}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função para verificar se uma pasta foi processada no S3
async function checkFolderProcessed(prodBucket, folderName, uploadedFiles = []) {
  try {
    // Verificar se existe a pasta "processed/CCB/" com os arquivos processados
    const processedPrefix = 'CCB/';

    console.log(`🔍 Verificando processamento em: processed/${processedPrefix}`);
    console.log(`📁 Arquivos enviados: ${uploadedFiles.length}`);
    
    // Verificar arquivos em processed/CCB/ (todas as páginas)
    let allProcessedFiles = [];
    let continuationToken = null;
    
    do {
      const processedCommand = new ListObjectsV2Command({
        Bucket: "ms-fgts-proposal-fgts-prd",
        Prefix: `processed/${processedPrefix}`,
        MaxKeys: 1000,
        ...(continuationToken && { ContinuationToken: continuationToken })
      });
      
      const processedResponse = await prodS3Client.send(processedCommand);
      const pageFiles = processedResponse.Contents ? processedResponse.Contents.map(obj => obj.Key) : [];
      allProcessedFiles = allProcessedFiles.concat(pageFiles);
      
      continuationToken = processedResponse.NextContinuationToken;
    } while (continuationToken);
    
    const processedFiles = allProcessedFiles;
    
    // Verificar arquivos em endossoContracts/CCB/ (enviados) - todas as páginas
    let allSentFiles = [];
    let sentContinuationToken = null;
    
    do {
      const sentCommand = new ListObjectsV2Command({
        Bucket: "ms-fgts-proposal-fgts-prd",
        Prefix: `endossoContracts/${processedPrefix}`,
        MaxKeys: 1000,
        ...(sentContinuationToken && { ContinuationToken: sentContinuationToken })
      });
      
      const sentResponse = await prodS3Client.send(sentCommand);
      const pageSentFiles = sentResponse.Contents ? sentResponse.Contents.map(obj => obj.Key) : [];
      allSentFiles = allSentFiles.concat(pageSentFiles);
      
      sentContinuationToken = sentResponse.NextContinuationToken;
    } while (sentContinuationToken);
    
    const sentFiles = allSentFiles;
    
    console.log(`✅ Encontrados ${processedFiles.length} arquivos processados em processed/CCB/`);
    console.log(`📤 Encontrados ${sentFiles.length} arquivos enviados em endossoContracts/CCB/`);
    
    // Extrair nomes dos arquivos (sem caminho)
    const processedFileNames = processedFiles.map(key => key.split('/').pop());
    const sentFileNames = sentFiles.map(key => key.split('/').pop());
    
    // Se temos arquivos específicos para verificar
    if (uploadedFiles.length > 0) {
      console.log(`🔍 Verificando ${uploadedFiles.length} arquivos específicos...`);
      
      // Extrair números de documento dos arquivos enviados
      const uploadedDocNumbers = uploadedFiles.map(fileName => {
        const parts = fileName.split('_');
        return parts[0]; // Primeira parte é o número do documento
      });
      
      // Extrair números de documento dos arquivos processados
      const processedDocNumbers = processedFileNames.map(fileName => {
        const parts = fileName.split('_');
        return parts[0]; // Primeira parte é o número do documento
      });
      
      // Verificar se todos os documentos foram processados
      const allProcessed = uploadedDocNumbers.every(docNumber => {
        const isProcessed = processedDocNumbers.includes(docNumber);
        if (!isProcessed) {
          console.log(`  ⏳ Aguardando documento: ${docNumber}`);
        } else {
          console.log(`  ✅ Processado documento: ${docNumber}`);
        }
        return isProcessed;
      });
      
      if (allProcessed) {
        console.log(`✅ Todos os ${uploadedFiles.length} documentos foram processados!`);
        return { 
          isProcessed: true, 
          processedCount: uploadedFiles.length,
          totalCount: uploadedFiles.length,
          stuckFiles: []
        };
      } else {
        const missingDocs = uploadedDocNumbers.filter(docNumber => !processedDocNumbers.includes(docNumber));
        const processedDocs = uploadedDocNumbers.filter(docNumber => processedDocNumbers.includes(docNumber));
        
        console.log(`📊 Status: ${processedDocs.length}/${uploadedFiles.length} documentos processados`);
        console.log(`✅ Processados: ${processedDocs.join(', ')}`);
        console.log(`⏳ Aguardando: ${missingDocs.join(', ')}`);
        
        // Criar lista de arquivos travados
        const stuckFiles = uploadedFiles
          .filter(fileName => {
            const docNumber = fileName.split('_')[0];
            return missingDocs.includes(docNumber);
          })
          .map(fileName => {
            const parts = fileName.split('_');
            const docNumber = parts[0];
            const reservationId = parts[2] ? parts[2].replace('.pdf', '') : '';
            return {
              folderName: folderName,
              fileName: fileName,
              documentNumber: docNumber,
              reservationId: reservationId
            };
          });
        
        // Se pelo menos 50% dos documentos foram processados, continuar aguardando
        const progressPercentage = (processedDocs.length / uploadedFiles.length) * 100;
        console.log(`📈 Progresso: ${progressPercentage.toFixed(1)}%`);
        
        return { 
          isProcessed: false, 
          processedCount: processedDocs.length,
          totalCount: uploadedFiles.length,
          stuckFiles: stuckFiles
        };
      }
    }
    
    // Lógica original para verificação geral
    // Se não há arquivos enviados e há arquivos processados, então todos foram processados
    if (sentFiles.length === 0 && processedFiles.length > 0) {
      console.log(`✅ Todos os arquivos foram processados! (0 enviados, ${processedFiles.length} processados)`);
      return { 
        isProcessed: true, 
        processedCount: processedFiles.length,
        totalCount: processedFiles.length,
        stuckFiles: []
      };
    }
    
    // Se ainda há arquivos enviados, o processamento não foi concluído
    if (sentFiles.length > 0) {
      console.log(`⏳ Ainda há ${sentFiles.length} arquivos aguardando processamento`);
      return { 
        isProcessed: false, 
        processedCount: 0,
        totalCount: sentFiles.length,
        stuckFiles: []
      };
    }
    
    // Se não há arquivos em nenhuma pasta
    if (sentFiles.length === 0 && processedFiles.length === 0) {
      console.log(`ℹ️  Nenhum arquivo encontrado em nenhuma pasta`);
      return { 
        isProcessed: false, 
        processedCount: 0,
        totalCount: 0,
        stuckFiles: []
      };
    }
    
    return { 
      isProcessed: false, 
      processedCount: 0,
      totalCount: 0,
      stuckFiles: []
    };
    
  } catch (error) {
    console.error(`❌ Erro ao verificar processamento: ${error.message}`);
    return false;
  }
}

// Função para deletar pasta do bucket de produção
async function deleteFolderFromS3(prodBucket, s3FolderPrefix) {
  console.log(`🗑️  Deletando pasta processada do S3: endossoContracts/CCB/`);
  
  try {
    // Listar todos os arquivos na pasta endossoContracts/CCB/
    const command = new ListObjectsV2Command({
      Bucket: "ms-fgts-proposal-fgts-prd",
      Prefix: `endossoContracts/CCB/`,
      MaxKeys: 1000
    });
    
    const response = await prodS3Client.send(command);
    const files = response.Contents ? response.Contents.map(obj => obj.Key) : [];
    
    if (files.length === 0) {
      console.log(`ℹ️  Pasta endossoContracts/CCB/ já está vazia no S3`);
      return { success: true, filesDeleted: 0 };
    }
    
    console.log(`📁 Deletando ${files.length} arquivos da pasta endossoContracts/CCB/`);
    
    let deletedCount = 0;
    let errorCount = 0;
    
    // Deletar cada arquivo
    for (let i = 0; i < files.length; i++) {
      const fileKey = files[i];
      try {
        const deleteCommand = new DeleteObjectCommand({
          Bucket: "ms-fgts-proposal-fgts-prd",
          Key: fileKey
        });
        
        await prodS3Client.send(deleteCommand);
        deletedCount++;
        console.log(`  ✅ [${i + 1}/${files.length}] Deletado do S3: ${fileKey}`);
        
      } catch (error) {
        errorCount++;
        console.error(`  ❌ [${i + 1}/${files.length}] Erro ao deletar ${fileKey}: ${error.message}`);
      }
    }
    
    console.log(`\n✅ Pasta endossoContracts/CCB/ deletada do S3 com sucesso!`);
    console.log(`   - Arquivos deletados: ${deletedCount}`);
    console.log(`   - Erros na deleção: ${errorCount}`);
    
    return { success: true, filesDeleted: deletedCount, errorCount };
    
  } catch (error) {
    console.error(`❌ Erro ao deletar pasta endossoContracts/CCB/: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função para aguardar processamento com timeout de 5 minutos
async function waitForProcessing(prodBucket, folderName, maxWaitMinutes = 30, uploadedFiles = []) {
  console.log(`⏳ Aguardando processamento da pasta: ${folderName}`);
  console.log(`⏰ Tempo máximo de espera: ${maxWaitMinutes} minutos`);
  console.log(`🚨 Timeout de progresso: 5 minutos (se não houver evolução)`);
  
  const startTime = Date.now();
  const maxWaitMs = maxWaitMinutes * 60 * 1000;
  const progressTimeoutMs = 5 * 60 * 1000; // 5 minutos
  let lastProgressTime = Date.now();
  let lastProcessedCount = 0;
  
  while (Date.now() - startTime < maxWaitMs) {
    const checkResult = await checkFolderProcessed(prodBucket, folderName, uploadedFiles);
    
    if (checkResult.isProcessed) {
      console.log(`✅ Pasta ${folderName} foi processada!`);
      return { success: true, stuckFiles: [] };
    }
    
    // Verificar se houve progresso
    const currentProcessedCount = checkResult.processedCount || 0;
    const currentTime = Date.now();
    
    if (currentProcessedCount > lastProcessedCount) {
      // Houve progresso, resetar o timer
      lastProgressTime = currentTime;
      lastProcessedCount = currentProcessedCount;
      console.log(`📈 Progresso detectado: ${currentProcessedCount}/${uploadedFiles.length} arquivos processados`);
    } else if (currentTime - lastProgressTime > progressTimeoutMs) {
      // Timeout de progresso atingido (5 minutos sem evolução)
      console.log(`⏰ TIMEOUT DE PROGRESSO: 5 minutos sem evolução detectada`);
      console.log(`📊 Status atual: ${currentProcessedCount}/${uploadedFiles.length} arquivos processados`);
      
      // Identificar arquivos travados
      const stuckFiles = checkResult.stuckFiles || [];
      
      console.log(`🚨 ${stuckFiles.length} arquivos travados detectados:`);
      stuckFiles.forEach(file => {
        console.log(`   - ${file.fileName} (${file.documentNumber})`);
      });
      
      return { 
        success: false, 
        reason: 'progress_timeout',
        stuckFiles: stuckFiles,
        processedCount: currentProcessedCount,
        totalCount: uploadedFiles.length
      };
    }
    
    const elapsedSeconds = Math.floor((currentTime - startTime) / 1000);
    const progressElapsedSeconds = Math.floor((currentTime - lastProgressTime) / 1000);
    console.log(`⏳ Aguardando... (${elapsedSeconds}s total, ${progressElapsedSeconds}s sem progresso)`);
    
    await new Promise(resolve => setTimeout(resolve, 30000)); // Aguarda 30 segundos
  }
  
  console.log(`⏰ Tempo limite excedido. Pasta ${folderName} pode não ter sido processada.`);
  return { success: false, reason: 'time_limit', stuckFiles: [] };
}

// Função para mover pasta local para "processed" (opcional)
async function moveLocalFolderToProcessed(localPath, folderName) {
  const sourcePath = path.join(localPath, folderName);
  const processedPath = path.join(localPath, 'processed', folderName);
  
  try {
    // Criar diretório processed se não existir
    await fs.mkdir(path.join(localPath, 'processed'), { recursive: true });
    
    // Mover pasta
    await fs.rename(sourcePath, processedPath);
    console.log(`📁 Pasta local movida para: ${processedPath}`);
    
    return { success: true };
  } catch (error) {
    console.error(`❌ Erro ao mover pasta local: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função para processar uma pasta local específica
async function processSingleLocalFolder(localPath, folderName, prodBucket, s3Prefix = '', maxWaitMinutes = 30, moveToProcessed = false) {
  console.log(`🚀 Iniciando processamento de pasta local única: ${folderName}\n`);
  
  try {
    // Verificar se a pasta local existe
    const folderPath = path.join(localPath, folderName);
    try {
      await fs.access(folderPath);
    } catch (error) {
      throw new Error(`Pasta local não encontrada: ${folderPath}`);
    }
    
    console.log(`✅ Pasta local ${folderName} encontrada`);
    
    const results = {
      processed: [],
      failed: [],
      stuckFiles: [],
      totalFiles: 0,
      totalSize: 0
    };
    
    console.log(`\n${'='.repeat(60)}`);
    console.log(`📦 PROCESSANDO PASTA LOCAL: ${folderName}`);
    console.log(`${'='.repeat(60)}`);
    
    try {
      // 1. Transferir pasta local para S3
      const transferResult = await transferLocalFolder(localPath, folderName, prodBucket, s3Prefix);
      
      if (!transferResult.success) {
        results.failed.push({ folder: folderName, error: transferResult.error });
        console.log(`❌ Falha ao transferir pasta ${folderName}`);
        return results;
      }
      
      results.totalFiles += transferResult.filesTransferred;
      results.totalSize += transferResult.totalSize || 0;
      
      // 2. Aguardar processamento
      const processed = await waitForProcessing(prodBucket, folderName, maxWaitMinutes, transferResult.uploadedFiles);
      
      if (!processed.success) {
        if (processed.reason === 'progress_timeout') {
          // Timeout de progresso - salvar arquivos travados
          console.log(`🚨 TIMEOUT DE PROGRESSO: Salvando ${processed.stuckFiles.length} arquivos travados`);
          results.stuckFiles.push(...processed.stuckFiles);
          
          // Continuar com a próxima pasta mesmo com arquivos travados
          console.log(`⏭️  Continuando para a próxima pasta...`);
        } else {
          // Outro tipo de falha
          results.failed.push({ folder: folderName, error: 'Processamento não concluído no tempo limite' });
          console.log(`❌ Processamento da pasta ${folderName} não foi concluído`);
          return results;
        }
      }
      
      // 3. Deletar pasta processada do S3
      const deleteResult = await deleteFolderFromS3(prodBucket, transferResult.s3Prefix);
      
      if (!deleteResult.success) {
        console.log(`⚠️  Aviso: Não foi possível deletar a pasta ${folderName} do S3: ${deleteResult.error}`);
      }
      
      // 4. Mover pasta local para "processed" (opcional)
      if (moveToProcessed) {
        const moveResult = await moveLocalFolderToProcessed(localPath, folderName);
        if (!moveResult.success) {
          console.log(`⚠️  Aviso: Não foi possível mover a pasta local ${folderName}: ${moveResult.error}`);
        }
      }
      
      results.processed.push(folderName);
      console.log(`✅ Pasta ${folderName} processada com sucesso!`);
      
    } catch (error) {
      console.error(`💥 Erro ao processar pasta ${folderName}: ${error.message}`);
      results.failed.push({ folder: folderName, error: error.message });
    }
    
    // Resumo final
    console.log(`\n${'='.repeat(60)}`);
    console.log('🎉 PROCESSAMENTO CONCLUÍDO!');
    console.log(`${'='.repeat(60)}`);
    console.log(`📊 Resumo:`);
    console.log(`   - Pasta processada: ${folderName}`);
    console.log(`   - Status: ${results.processed.length > 0 ? 'Sucesso' : 'Falha'}`);
    console.log(`   - Total de arquivos: ${results.totalFiles}`);
    console.log(`   - Tamanho total: ${results.totalSize} bytes`);
    
    if (results.processed.length > 0) {
      console.log(`\n✅ Pasta processada com sucesso:`);
      console.log(`   - ${folderName}`);
    }
    
    if (results.failed.length > 0) {
      console.log(`\n❌ Falha no processamento:`);
      results.failed.forEach(fail => {
        console.log(`   - ${fail.folder}: ${fail.error}`);
      });
    }
    
    return results;
    
  } catch (error) {
    console.error('\n💥 Erro durante o processamento:', error.message);
    throw error;
  }
}

// Função principal para processar todas as pastas locais
async function processAllLocalFolders(localPath, prodBucket, s3Prefix = '', maxWaitMinutes = 30, moveToProcessed = false) {
  console.log('🚀 Iniciando processamento de CCBs locais em lote...\n');
  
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
      console.log('ℹ️  Nenhuma pasta encontrada para processar');
      return;
    }
    
    console.log(`📁 Pastas encontradas:`);
    folders.forEach((folder, index) => {
      console.log(`   ${index + 1}. ${folder}`);
    });
    
    console.log(`\n🔄 RESUMO DO PROCESSAMENTO:`);
    console.log(`   - Total de pastas: ${folders.length}`);
    console.log(`   - Processamento: SEQUENCIAL (uma pasta por vez)`);
    console.log(`   - Tempo máximo por pasta: ${maxWaitMinutes} minutos`);
    console.log(`   - Pausa entre pastas: 10 segundos`);
    console.log(`   - Bucket destino: ${prodBucket}`);
    console.log(`\n🚀 Iniciando processamento sequencial...\n`);
    
    const results = {
      processed: [],
      failed: [],
      stuckFiles: [],
      totalFiles: 0,
      totalSize: 0
    };
    
    // Processar cada pasta sequencialmente
    for (let i = 0; i < folders.length; i++) {
      const folderName = folders[i];
      
      console.log(`\n${'='.repeat(60)}`);
      console.log(`📦 PROCESSANDO PASTA ${i + 1}/${folders.length}: ${folderName}`);
      console.log(`🕐 Início: ${new Date().toLocaleString('pt-BR')}`);
      console.log(`${'='.repeat(60)}`);
      
      try {
        // 1. Transferir pasta local para S3
        console.log(`📤 ETAPA 1: Transferindo pasta "${folderName}" para S3...`);
        const transferResult = await transferLocalFolder(localPath, folderName, prodBucket, s3Prefix);
        
        if (!transferResult.success) {
          results.failed.push({ folder: folderName, error: transferResult.error });
          console.log(`❌ Falha ao transferir pasta ${folderName}`);
          continue;
        }
        
        results.totalFiles += transferResult.filesTransferred;
        results.totalSize += transferResult.totalSize || 0;
        
        // 2. Aguardar processamento
        console.log(`⏳ ETAPA 2: Aguardando processamento da pasta "${folderName}"...`);
        const processed = await waitForProcessing(prodBucket, folderName, maxWaitMinutes, transferResult.uploadedFiles);
        
        if (!processed.success) {
          if (processed.reason === 'progress_timeout') {
            // Timeout de progresso - salvar arquivos travados
            console.log(`🚨 TIMEOUT DE PROGRESSO: Salvando ${processed.stuckFiles.length} arquivos travados`);
            results.stuckFiles.push(...processed.stuckFiles);
            
            // Continuar com a próxima pasta mesmo com arquivos travados
            console.log(`⏭️  Continuando para a próxima pasta...`);
          } else {
            // Outro tipo de falha
            results.failed.push({ folder: folderName, error: 'Processamento não concluído no tempo limite' });
            console.log(`❌ Processamento da pasta ${folderName} não foi concluído`);
            continue;
          }
        }
        
        // 3. Deletar pasta processada do S3
        console.log(`🗑️  ETAPA 3: Deletando pasta "${folderName}" do S3...`);
        const deleteResult = await deleteFolderFromS3(prodBucket, transferResult.s3Prefix);
        
        if (!deleteResult.success) {
          console.log(`⚠️  Aviso: Não foi possível deletar a pasta ${folderName} do S3: ${deleteResult.error}`);
        }
        
        // 4. Mover pasta local para "processed" (opcional)
        if (moveToProcessed) {
          console.log(`📁 ETAPA 4: Movendo pasta "${folderName}" para pasta processed...`);
          const moveResult = await moveLocalFolderToProcessed(localPath, folderName);
          if (!moveResult.success) {
            console.log(`⚠️  Aviso: Não foi possível mover a pasta local ${folderName}: ${moveResult.error}`);
          }
        }
        
        results.processed.push(folderName);
        console.log(`✅ Pasta ${folderName} processada com sucesso!`);
        console.log(`🕐 Fim: ${new Date().toLocaleString('pt-BR')}`);
        
        // Aguardar um pouco antes da próxima pasta
        if (i < folders.length - 1) {
          console.log(`\n⏸️  Aguardando 10 segundos antes da próxima pasta...`);
          await new Promise(resolve => setTimeout(resolve, 10000));
        }
        
      } catch (error) {
        console.error(`💥 Erro ao processar pasta ${folderName}: ${error.message}`);
        results.failed.push({ folder: folderName, error: error.message });
      }
    }
    
    // Salvar arquivos travados em CSV se houver
    if (results.stuckFiles.length > 0) {
      console.log(`\n📄 Salvando arquivos travados em CSV...`);
      const csvResult = await saveStuckFilesToCSV(results.stuckFiles);
      if (csvResult.success) {
        console.log(`✅ CSV salvo com sucesso: ${csvResult.filePath}`);
      } else {
        console.log(`❌ Erro ao salvar CSV: ${csvResult.error}`);
      }
    }
    
    // Gerar relatório final
    console.log(`\n📄 Gerando relatório final...`);
    const reportFileName = await generateFinalReport('batch', results, {
      localPath,
      prodBucket,
      s3Prefix,
      maxWaitMinutes,
      moveToProcessed
    });
    
    // Resumo final
    console.log(`\n${'='.repeat(60)}`);
    console.log('🎉 PROCESSAMENTO CONCLUÍDO!');
    console.log(`${'='.repeat(60)}`);
    console.log(`📊 Resumo:`);
    console.log(`   - Total de pastas: ${folders.length}`);
    console.log(`   - Pastas processadas: ${results.processed.length}`);
    console.log(`   - Pastas com falha: ${results.failed.length}`);
    console.log(`   - Arquivos travados: ${results.stuckFiles.length}`);
    console.log(`   - Total de arquivos: ${results.totalFiles}`);
    console.log(`   - Tamanho total: ${(results.totalSize / 1024 / 1024).toFixed(2)} MB`);
    if (reportFileName) {
      console.log(`   - Relatório: ${reportFileName}`);
    }
    
    if (results.processed.length > 0) {
      console.log(`\n✅ Pastas processadas com sucesso:`);
      results.processed.forEach(folder => {
        console.log(`   - ${folder}`);
      });
    }
    
    if (results.failed.length > 0) {
      console.log(`\n❌ Pastas com falha:`);
      results.failed.forEach(fail => {
        console.log(`   - ${fail.folder}: ${fail.error}`);
      });
    }
    
    if (results.stuckFiles.length > 0) {
      console.log(`\n🚨 Arquivos travados (${results.stuckFiles.length}):`);
      console.log(`   📄 Detalhes salvos em: stuck-files.csv`);
      console.log(`   📋 Primeiros 5 arquivos travados:`);
      results.stuckFiles.slice(0, 5).forEach(file => {
        console.log(`      - ${file.fileName} (${file.documentNumber})`);
      });
      if (results.stuckFiles.length > 5) {
        console.log(`      ... e mais ${results.stuckFiles.length - 5} arquivos`);
      }
    }
    
    return results;
    
  } catch (error) {
    console.error('\n💥 Erro durante o processamento:', error.message);
    throw error;
  }
}

// Configuração do CLI
program
  .name('ccb-local-transfer')
  .description('Script para transferir CCBs de pasta local seguindo o fluxo de processamento')
  .version('1.0.0');

program
  .option('-l, --local-path <path>', 'Caminho da pasta local com as CCBs')
  .option('-p, --prod-bucket <bucket>', 'Bucket S3 de produção')
  .option('--s3-prefix <prefix>', 'Prefixo para organizar arquivos no S3 (ex: "ccbs/")')
  .option('--single-folder <folder>', 'Processar apenas uma pasta específica (ex: "batch-001")')
  .option('--wait-time <minutes>', 'Tempo máximo de espera por pasta (padrão: 30)', '30')
  .option('--move-processed', 'Mover pastas processadas para subpasta "processed"')
  .option('--dry-run', 'Simular o processo sem executar')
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
  if (!options.localPath || !options.prodBucket) {
    console.error('❌ Parâmetros obrigatórios não fornecidos');
    console.error('Uso: node transfer-ccb-local.js --local-path <path> --prod-bucket <bucket> [--single-folder <folder>]');
    process.exit(1);
  }
  
  const maxWaitMinutes = parseInt(options.waitTime) || 30;
  
  // Modo de processamento de pasta única
  if (options.singleFolder) {
    if (options.dryRun) {
      console.log('🔍 Modo de simulação ativado');
      console.log(`📋 Processamento de pasta única que seria executado:`);
      console.log(`   - Pasta local: ${options.localPath}`);
      console.log(`   - Bucket destino: ${options.prodBucket}`);
      console.log(`   - Pasta: ${options.singleFolder}`);
      if (options.s3Prefix) {
        console.log(`   - Prefixo S3: ${options.s3Prefix}`);
      }
      console.log(`   - Tempo máximo de espera: ${maxWaitMinutes} minutos`);
      console.log(`   - Mover para processed: ${options.moveProcessed ? 'Sim' : 'Não'}`);
      console.log('\nPara executar o processamento real, remova a flag --dry-run');
      return;
    }
    
    // Executar processamento de pasta única
    await processSingleLocalFolder(
      options.localPath,
      options.singleFolder,
      options.prodBucket,
      options.s3Prefix || '',
      maxWaitMinutes,
      options.moveProcessed || false
    );
    return;
  }
  
  // Modo de processamento em lote (padrão)
  if (options.dryRun) {
    console.log('🔍 Modo de simulação ativado');
    console.log(`📋 Processamento em lote que seria executado:`);
    console.log(`   - Pasta local: ${options.localPath}`);
    console.log(`   - Bucket destino: ${options.prodBucket}`);
    if (options.s3Prefix) {
      console.log(`   - Prefixo S3: ${options.s3Prefix}`);
    }
    console.log(`   - Tempo máximo de espera: ${maxWaitMinutes} minutos`);
    console.log(`   - Mover para processed: ${options.moveProcessed ? 'Sim' : 'Não'}`);
    console.log('\nPara executar o processo real, remova a flag --dry-run');
    return;
  }
  
  // Executar processamento em lote
  await processAllLocalFolders(
    options.localPath,
    options.prodBucket,
    options.s3Prefix || '',
    maxWaitMinutes,
    options.moveProcessed || false
  );
}

// Função para gerar relatório final
async function generateFinalReport(operationType, results, options = {}) {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportFileName = `local-transfer-report-${operationType}-${timestamp}.json`;
    
    const report = {
      timestamp: new Date().toISOString(),
      operationType: operationType,
      options: options,
      summary: {
        totalFolders: results.processed?.length || 0,
        failedFolders: results.failed?.length || 0,
        totalFiles: results.totalFiles || 0,
        totalSize: results.totalSize || 0,
        totalSizeMB: results.totalSize ? (results.totalSize / 1024 / 1024).toFixed(2) : '0',
        stuckFiles: results.stuckFiles?.length || 0
      },
      details: results,
      status: results.failed?.length === 0 ? 'SUCCESS' : 'PARTIAL_SUCCESS'
    };
    
    await fs.writeFile(reportFileName, JSON.stringify(report, null, 2));
    console.log(`\n📄 Relatório salvo em: ${reportFileName}`);
    
    return reportFileName;
  } catch (error) {
    console.error(`❌ Erro ao gerar relatório: ${error.message}`);
    return null;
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
  processAllLocalFolders,
  processSingleLocalFolder,
  transferLocalFolder,
  waitForProcessing,
  deleteFolderFromS3,
  listLocalFolders,
  saveStuckFilesToCSV,
  generateFinalReport
};
