#!/usr/bin/env node

const { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { program } = require('commander');
const fs = require('fs').promises;
require('dotenv').config();

// Configuração dos clientes S3
const devS3Client = new S3Client({
  region: process.env.DEV_AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.DEV_AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.DEV_AWS_SECRET_ACCESS_KEY,
    sessionToken: process.env.DEV_AWS_SESSION_TOKEN,
  }
});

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

// Função para listar pastas no bucket de desenvolvimento
async function listFolders(bucket, prefix = '') {
  console.log(`📋 Listando pastas no bucket: ${bucket}${prefix ? ` com prefixo: ${prefix}` : ''}`);
  
  try {
    const command = new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix,
      Delimiter: '/'
    });
    
    const response = await devS3Client.send(command);
    const folders = response.CommonPrefixes ? response.CommonPrefixes.map(prefix => prefix.Prefix) : [];
    
    console.log(`✅ Encontradas ${folders.length} pastas`);
    return folders;
  } catch (error) {
    console.error(`❌ Erro ao listar pastas: ${error.message}`);
    throw error;
  }
}

// Função para listar arquivos em uma pasta específica
async function listFilesInFolder(bucket, folderPrefix) {
  try {
    console.log(`📋 Listando TODOS os arquivos da pasta: ${folderPrefix}`);
    
    let allFiles = [];
    let continuationToken = null;
    let pageCount = 0;
    
    do {
      pageCount++;
      console.log(`  📄 Buscando página ${pageCount}...`);
      
      const command = new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: folderPrefix,
        MaxKeys: 1000,
        ...(continuationToken && { ContinuationToken: continuationToken })
      });
      
      const response = await devS3Client.send(command);
      const pageFiles = response.Contents ? response.Contents.map(obj => obj.Key) : [];
      allFiles = allFiles.concat(pageFiles);
      
      continuationToken = response.NextContinuationToken;
      
      console.log(`  ✅ Página ${pageCount}: ${pageFiles.length} arquivos encontrados`);
      
    } while (continuationToken);
    
    console.log(`📊 Total de arquivos listados: ${allFiles.length}`);
    
    // Filtrar apenas arquivos (não pastas) e apenas arquivos PDF
    const fileKeys = allFiles.filter(key => {
      // Não é uma pasta
      if (key.endsWith('/') || key === folderPrefix) {
        return false;
      }
      
      // Verificar se é um arquivo PDF
      const fileName = key.split('/').pop();
      const isPdf = fileName.toLowerCase().endsWith('.pdf');
      
      if (!isPdf) {
        console.log(`  ⚠️  Arquivo ignorado (não é PDF): ${fileName}`);
      }
      
      return isPdf;
    });
    
    console.log(`✅ Total de arquivos PDF válidos: ${fileKeys.length}`);
    return fileKeys;
  } catch (error) {
    console.error(`❌ Erro ao listar arquivos da pasta ${folderPrefix}: ${error.message}`);
    throw error;
  }
}

// Função para transferir uma pasta específica
async function transferFolder(devBucket, folderPrefix, prodBucket) {
  console.log(`\n🔄 Transferindo pasta: ${folderPrefix}`);
  
  try {
    // Listar arquivos na pasta
    const files = await listFilesInFolder(devBucket, folderPrefix);
    
    if (files.length === 0) {
      console.log(`ℹ️  Pasta ${folderPrefix} está vazia`);
      return { success: true, filesTransferred: 0, uploadedFiles: [] };
    }
    
    console.log(`📁 Encontrados ${files.length} arquivos PDF na pasta`);
    
    // VALIDAÇÃO: Verificar se não excede o limite de 600 arquivos
    const BATCH_SIZE = 600;
    if (files.length > BATCH_SIZE) {
      console.log(`⚠️  Pasta tem ${files.length} arquivos, será processada em lotes de ${BATCH_SIZE}`);
      
      // Processar em lotes
      const batches = [];
      for (let i = 0; i < files.length; i += BATCH_SIZE) {
        batches.push(files.slice(i, i + BATCH_SIZE));
      }
      
      console.log(`📦 Processando em ${batches.length} lotes`);
      
      let totalTransferred = 0;
      let totalSize = 0;
      const allUploadedFiles = [];
      const allFailedFiles = [];
      
      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        console.log(`\n🔄 Processando lote ${i + 1}/${batches.length} (${batch.length} arquivos)`);
        
        const batchResult = await processBatchOfFiles(devBucket, batch, i + 1, prodBucket, 30);
        
        if (batchResult.success) {
          totalTransferred += batchResult.filesProcessed || 0;
          totalSize += batchResult.totalSize || 0;
          console.log(`✅ Lote ${i + 1} processado com sucesso`);
        } else {
          console.log(`❌ Lote ${i + 1} falhou: ${batchResult.error || batchResult.reason}`);
          if (batchResult.stuckFiles) {
            allFailedFiles.push(...batchResult.stuckFiles);
          }
        }
        
        // Pausa entre lotes
        if (i < batches.length - 1) {
          console.log(`⏸️  Aguardando 5 segundos antes do próximo lote...`);
          await new Promise(resolve => setTimeout(resolve, 5000));
        }
      }
      
      console.log(`\n✅ Pasta ${folderPrefix} processada em lotes!`);
      console.log(`   - Total de arquivos transferidos: ${totalTransferred}`);
      console.log(`   - Total de arquivos com erro: ${allFailedFiles.length}`);
      console.log(`   - Tamanho total: ${totalSize} bytes`);
      
      return { 
        success: true, 
        filesTransferred: totalTransferred, 
        totalSize,
        uploadedFiles: allUploadedFiles,
        failedFiles: allFailedFiles
      };
      
    } else {
      // Pasta pequena (menos de 600 arquivos) - processar diretamente
      console.log(`📦 Processando pasta completa (menos de ${BATCH_SIZE} arquivos)`);
      
      let transferredCount = 0;
      let skippedCount = 0;
      let totalSize = 0;
      const uploadedFiles = [];
      const failedFiles = [];
      
      // Transferir cada arquivo
      for (let i = 0; i < files.length; i++) {
        const fileKey = files[i];
        try {
          // Extrair apenas o nome do arquivo, sem o caminho da pasta
          const fileName = fileKey.split('/').pop();
          
          // Validar se é um arquivo PDF
          if (!fileName.toLowerCase().endsWith('.pdf')) {
            console.log(`  ⚠️  Arquivo ignorado (não é PDF): ${fileName}`);
            continue;
          }
          
          console.log(`  📥 [${i + 1}/${files.length}] Transferindo: ${fileName}`);
          
          // Verificar se o arquivo já existe no S3 antes de fazer upload
          const s3Key = `endossoContracts/CCB/${fileName}`;
          
          try {
            const headCommand = new HeadObjectCommand({
              Bucket: prodBucket,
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
          
          // Download do arquivo
          const downloadCommand = new GetObjectCommand({
            Bucket: devBucket,
            Key: `${fileKey}`
          });
          
          const downloadResponse = await devS3Client.send(downloadCommand);
          const chunks = [];
          
          for await (const chunk of downloadResponse.Body) {
            chunks.push(chunk);
          }
          
          const fileBuffer = Buffer.concat(chunks);
          totalSize += fileBuffer.length;
          
          // Upload para produção
          const uploadCommand = new PutObjectCommand({
            Bucket: prodBucket,
            Key: s3Key,
            Body: fileBuffer,
            ContentType: downloadResponse.ContentType,
            Metadata: {
              ...downloadResponse.Metadata,
              'original-bucket': devBucket,
              'original-key': fileKey,
              'original-folder': folderPrefix,
              'transfer-timestamp': new Date().toISOString()
            }
          });
          
          await prodS3Client.send(uploadCommand);
          transferredCount++;
          uploadedFiles.push(fileName);
          
          console.log(`  ✅ [${i + 1}/${files.length}] Transferido: ${fileName} (${fileBuffer.length} bytes)`);
          
        } catch (error) {
          console.error(`  ❌ [${i + 1}/${files.length}] Erro ao transferir ${fileName}: ${error.message}`);
          failedFiles.push({
            fileName: fileName,
            error: error.message
          });
        }
      }
      
      console.log(`\n✅ Pasta ${folderPrefix} transferida com sucesso!`);
      console.log(`   - Arquivos transferidos: ${transferredCount}`);
      console.log(`   - Arquivos pulados (já existiam): ${skippedCount}`);
      console.log(`   - Arquivos com erro: ${failedFiles.length}`);
      console.log(`   - Tamanho total: ${totalSize} bytes`);
      
      return { 
        success: true, 
        filesTransferred: transferredCount, 
        totalSize,
        uploadedFiles,
        failedFiles
      };
    }
    
  } catch (error) {
    console.error(`❌ Erro ao transferir pasta ${folderPrefix}: ${error.message}`);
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
        Bucket: prodBucket,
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
        Bucket: prodBucket,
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
async function deleteFolder(prodBucket, folderPrefix) {
  console.log(`🗑️  Deletando pasta processada do S3: endossoContracts/CCB/`);
  
  try {
    // Listar todos os arquivos na pasta endossoContracts/CCB/
    const command = new ListObjectsV2Command({
      Bucket: prodBucket,
      Prefix: 'endossoContracts/CCB/',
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
          Bucket: prodBucket,
          Key: fileKey,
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

// Função para processar arquivos em lotes de 600
async function processBatchOfFiles(devBucket, files, batchNumber, prodBucket, maxWaitMinutes = 30) {
  const BATCH_SIZE = 600;
  const batchFolderName = `lote-${String(batchNumber).padStart(3, '0')}`;
  
  console.log(`\n${'='.repeat(60)}`);
  console.log(`📦 PROCESSANDO LOTE ${batchNumber}: ${batchFolderName}`);
  console.log(`📁 Arquivos no lote: ${files.length}`);
  console.log(`${'='.repeat(60)}`);
  
  try {
            // 1. Transferir arquivos do lote
        console.log(`📤 ETAPA 1: Transferindo ${files.length} arquivos do lote ${batchNumber}...`);
        const transferResult = await transferFilesFromBatch(devBucket, files, prodBucket);
    
    if (!transferResult.success) {
      throw new Error(`Falha ao transferir lote ${batchNumber}: ${transferResult.error}`);
    }
    
    // 2. Aguardar processamento
    console.log(`⏳ ETAPA 2: Aguardando processamento do lote ${batchNumber}...`);
    const processed = await waitForProcessing(prodBucket, batchFolderName, maxWaitMinutes, transferResult.uploadedFiles);
    
    if (!processed.success) {
      if (processed.reason === 'progress_timeout') {
        console.log(`🚨 TIMEOUT DE PROGRESSO no lote ${batchNumber}: ${processed.stuckFiles.length} arquivos travados`);
        return {
          success: false,
          reason: 'progress_timeout',
          stuckFiles: processed.stuckFiles,
          processedCount: processed.processedCount,
          totalCount: processed.totalCount
        };
      } else {
        throw new Error(`Processamento do lote ${batchNumber} não foi concluído no tempo limite`);
      }
    }
    
    // 3. Deletar arquivos processados
    console.log(`🗑️  ETAPA 3: Deletando arquivos processados do lote ${batchNumber}...`);
    const deleteResult = await deleteFolder(prodBucket, batchFolderName);
    
    if (!deleteResult.success) {
      console.log(`⚠️  Aviso: Não foi possível deletar arquivos do lote ${batchNumber}: ${deleteResult.error}`);
    }
    
    console.log(`✅ Lote ${batchNumber} processado com sucesso!`);
    return {
      success: true,
      filesProcessed: transferResult.filesTransferred,
      totalSize: transferResult.totalSize
    };
    
  } catch (error) {
    console.error(`❌ Erro ao processar lote ${batchNumber}: ${error.message}`);
    return {
      success: false,
      error: error.message
    };
  }
}

// Função para transferir arquivos de um lote específico
async function transferFilesFromBatch(devBucket, files, prodBucket) {
          console.log(`🔄 Transferindo ${files.length} arquivos PDF do lote`);
    
    try {
      let transferredCount = 0;
      let skippedCount = 0;
      let totalSize = 0;
      const uploadedFiles = [];
      const failedFiles = [];
      
      // Transferir cada arquivo
      for (let i = 0; i < files.length; i++) {
        const fileKey = files[i];
        try {
          // Extrair apenas o nome do arquivo, sem o caminho da pasta
          const fileName = fileKey.split('/').pop();
          
          // Validar se é um arquivo PDF
          if (!fileName.toLowerCase().endsWith('.pdf')) {
            console.log(`  ⚠️  [${i + 1}/${files.length}] Arquivo ignorado (não é PDF): ${fileName}`);
            continue;
          }
          
          console.log(`  📥 [${i + 1}/${files.length}] Transferindo: ${fileName}`);
          
          // Verificar se o arquivo já existe no S3 antes de fazer upload
          const s3Key = `endossoContracts/CCB/${fileName}`;
        
        try {
          const headCommand = new HeadObjectCommand({
            Bucket: prodBucket,
            Key: s3Key
          });
          
          await prodS3Client.send(headCommand);
          
          // Arquivo já existe
          console.log(`  ⚠️  Arquivo já existe no S3: ${fileName} (pulando...)`);
          skippedCount++;
          continue;
          
        } catch (error) {
          if (error.name === 'NotFound') {
            // Arquivo não existe, pode fazer upload
            console.log(`  📥 Arquivo não existe no S3: ${fileName} (fazendo upload...)`);
          } else {
            // Outro erro, logar e continuar
            console.log(`  ⚠️  Erro ao verificar arquivo ${fileName}: ${error.message} (tentando upload...)`);
          }
        }
        
        // Download do arquivo
        const downloadCommand = new GetObjectCommand({
          Bucket: devBucket,
          Key: `${fileKey}`
        });
        
        const downloadResponse = await devS3Client.send(downloadCommand);
        const chunks = [];
        
        for await (const chunk of downloadResponse.Body) {
          chunks.push(chunk);
        }
        
        const fileBuffer = Buffer.concat(chunks);
        totalSize += fileBuffer.length;
        
        // Upload para produção
        const uploadCommand = new PutObjectCommand({
          Bucket: prodBucket,
          Key: s3Key,
          Body: fileBuffer,
          ContentType: downloadResponse.ContentType,
          Metadata: {
            ...downloadResponse.Metadata,
            'original-bucket': devBucket,
            'original-key': fileKey,
            'batch-transfer': 'true',
            'transfer-timestamp': new Date().toISOString()
          }
        });
        
        await prodS3Client.send(uploadCommand);
        transferredCount++;
        uploadedFiles.push(fileName);
        
        console.log(`  ✅ [${i + 1}/${files.length}] Transferido: ${fileName} (${fileBuffer.length} bytes)`);
        
      } catch (error) {
        console.error(`  ❌ [${i + 1}/${files.length}] Erro ao transferir ${fileName}: ${error.message}`);
        failedFiles.push({
          fileName: fileName,
          error: error.message
        });
      }
    }
    
    console.log(`\n✅ Lote transferido com sucesso!`);
    console.log(`   - Arquivos transferidos: ${transferredCount}`);
    console.log(`   - Arquivos pulados (já existiam): ${skippedCount}`);
    console.log(`   - Arquivos com erro: ${failedFiles.length}`);
    console.log(`   - Tamanho total: ${totalSize} bytes`);
    
    return { 
      success: true, 
      filesTransferred: transferredCount, 
      totalSize,
      uploadedFiles,
      failedFiles
    };
    
  } catch (error) {
    console.error(`❌ Erro ao transferir lote: ${error.message}`);
    return { success: false, error: error.message };
  }
}

// Função para processar uma pasta específica
async function processSingleFolder(devBucket, folderName, prodBucket, maxWaitMinutes = 30) {
  console.log(`🚀 Iniciando processamento de pasta única: ${folderName}\n`);
  
  try {
    // Listar arquivos na pasta para verificar se existe
    console.log(`🔍 Verificando se a pasta ${folderName} existe...`);
    const files = await listFilesInFolder(devBucket, folderName);
    
    if (files.length === 0) {
      throw new Error(`Pasta ${folderName} não encontrada ou está vazia no bucket ${devBucket}`);
    }
    
    console.log(`✅ Pasta ${folderName} encontrada com ${files.length} arquivos`);
    
    const results = {
      processed: [],
      failed: [],
      stuckFiles: [],
      totalFiles: 0,
      totalSize: 0
    };
    
    console.log(`\n${'='.repeat(60)}`);
    console.log(`📦 PROCESSANDO PASTA: ${folderName}`);
    console.log(`📊 Total de arquivos: ${files.length}`);
    console.log(`📄 Apenas arquivos PDF serão processados`);
    console.log(`${'='.repeat(60)}`);
    
    // Verificar se precisa processar em lotes
    const BATCH_SIZE = 600;
    const needsBatching = files.length > BATCH_SIZE;
    
    if (needsBatching) {
      console.log(`🔄 Processando em lotes de ${BATCH_SIZE} arquivos...`);
      console.log(`📦 Total de lotes: ${Math.ceil(files.length / BATCH_SIZE)}`);
      
      // Dividir arquivos em lotes
      const batches = [];
      for (let i = 0; i < files.length; i += BATCH_SIZE) {
        batches.push(files.slice(i, i + BATCH_SIZE));
      }
      
      console.log(`\n🚀 Iniciando processamento de ${batches.length} lotes...`);
      
      // Processar cada lote
      for (let i = 0; i < batches.length; i++) {
        const batchFiles = batches[i];
        const batchNumber = i + 1;
        
        console.log(`\n${'='.repeat(60)}`);
        console.log(`📦 PROCESSANDO LOTE ${batchNumber}/${batches.length}`);
        console.log(`📁 Arquivos no lote: ${batchFiles.length}`);
        console.log(`🕐 Início: ${new Date().toLocaleString('pt-BR')}`);
        console.log(`${'='.repeat(60)}`);
        
        try {
          const batchResult = await processBatchOfFiles(devBucket, batchFiles, batchNumber, prodBucket, maxWaitMinutes);
          
          if (batchResult.success) {
            results.totalFiles += batchResult.filesProcessed;
            results.totalSize += batchResult.totalSize || 0;
            console.log(`✅ Lote ${batchNumber} processado com sucesso!`);
          } else if (batchResult.reason === 'progress_timeout') {
            // Timeout de progresso - salvar arquivos travados
            console.log(`🚨 TIMEOUT DE PROGRESSO no lote ${batchNumber}: ${batchResult.stuckFiles.length} arquivos travados`);
            results.stuckFiles.push(...batchResult.stuckFiles);
            
            // Continuar com o próximo lote mesmo com arquivos travados
            console.log(`⏭️  Continuando para o próximo lote...`);
          } else {
            // Outro tipo de falha
            results.failed.push({ folder: folderName, batch: batchNumber, error: batchResult.error });
            console.log(`❌ Falha no lote ${batchNumber}: ${batchResult.error}`);
            continue;
          }
          
        } catch (error) {
          console.error(`💥 Erro ao processar lote ${batchNumber}: ${error.message}`);
          results.failed.push({ folder: folderName, batch: batchNumber, error: error.message });
        }
        
        // Pausa entre lotes (exceto no último)
        if (i < batches.length - 1) {
          console.log(`\n⏸️  Aguardando 10 segundos antes do próximo lote...`);
          await new Promise(resolve => setTimeout(resolve, 10000));
        }
      }
      
      results.processed.push(folderName);
      
    } else {
      // Processar pasta completa (menos de 600 arquivos)
      console.log(`🔄 Processando pasta completa (${files.length} arquivos)...`);
      
      try {
        // 1. Transferir pasta
        const transferResult = await transferFolder(devBucket, folderName, prodBucket);
        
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
        
        // 3. Deletar pasta processada
        const deleteResult = await deleteFolder(prodBucket, folderName);
        
        if (!deleteResult.success) {
          console.log(`⚠️  Aviso: Não foi possível deletar a pasta ${folderName}: ${deleteResult.error}`);
        }
        
        results.processed.push(folderName);
        console.log(`✅ Pasta ${folderName} processada com sucesso!`);
        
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
    
    // Resumo final
    console.log(`\n${'='.repeat(60)}`);
    console.log('🎉 PROCESSAMENTO CONCLUÍDO!');
    console.log(`${'='.repeat(60)}`);
    console.log(`📊 Resumo:`);
    console.log(`   - Pasta processada: ${folderName}`);
    console.log(`   - Status: ${results.processed.length > 0 ? 'Sucesso' : 'Falha'}`);
    console.log(`   - Total de arquivos: ${results.totalFiles}`);
    console.log(`   - Tamanho total: ${results.totalSize} bytes`);
    console.log(`   - Arquivos travados: ${results.stuckFiles.length}`);
    
    if (results.processed.length > 0) {
      console.log(`\n✅ Pasta processada com sucesso:`);
      console.log(`   - ${folderName}`);
    }
    
    if (results.failed.length > 0) {
      console.log(`\n❌ Falhas no processamento:`);
      results.failed.forEach(fail => {
        if (fail.batch) {
          console.log(`   - ${fail.folder} (lote ${fail.batch}): ${fail.error}`);
        } else {
          console.log(`   - ${fail.folder}: ${fail.error}`);
        }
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

// Função principal para processar todas as pastas
async function processAllFolders(devBucket, prodBucket, prefix = '', maxWaitMinutes = 30) {
  console.log('🚀 Iniciando processamento de CCBs em lote...\n');
  
  try {
    // Listar todas as pastas
    const folders = await listFolders(devBucket, prefix);
    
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
    console.log(`   - Lotes: Máximo 600 arquivos por lote`);
    console.log(`   - Tempo máximo por pasta: ${maxWaitMinutes} minutos`);
    console.log(`   - Pausa entre pastas: 10 segundos`);
    console.log(`   - Bucket origem: ${devBucket}`);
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
      const folder = folders[i];
      
      console.log(`\n${'='.repeat(60)}`);
      console.log(`📦 PROCESSANDO PASTA ${i + 1}/${folders.length}: ${folder}`);
      console.log(`🕐 Início: ${new Date().toLocaleString('pt-BR')}`);
      console.log(`${'='.repeat(60)}`);
      
      try {
        // 1. Transferir pasta
        console.log(`📤 ETAPA 1: Transferindo pasta "${folder}" para S3...`);
        const transferResult = await transferFolder(devBucket, folder, prodBucket);
        
        if (!transferResult.success) {
          results.failed.push({ folder, error: transferResult.error });
          console.log(`❌ Falha ao transferir pasta ${folder}`);
          continue;
        }
        
        results.totalFiles += transferResult.filesTransferred;
        results.totalSize += transferResult.totalSize || 0;
        
        // 2. Aguardar processamento
        console.log(`⏳ ETAPA 2: Aguardando processamento da pasta "${folder}"...`);
        const processed = await waitForProcessing(prodBucket, folder, maxWaitMinutes, transferResult.uploadedFiles);
        
        if (!processed.success) {
          if (processed.reason === 'progress_timeout') {
            // Timeout de progresso - salvar arquivos travados
            console.log(`🚨 TIMEOUT DE PROGRESSO: Salvando ${processed.stuckFiles.length} arquivos travados`);
            results.stuckFiles.push(...processed.stuckFiles);
            
            // Continuar com a próxima pasta mesmo com arquivos travados
            console.log(`⏭️  Continuando para a próxima pasta...`);
          } else {
            // Outro tipo de falha
            results.failed.push({ folder, error: 'Processamento não concluído no tempo limite' });
            console.log(`❌ Processamento da pasta ${folder} não foi concluído`);
            continue;
          }
        }
        
        // 3. Deletar pasta processada
        console.log(`🗑️  ETAPA 3: Deletando pasta "${folder}" do S3...`);
        const deleteResult = await deleteFolder(prodBucket, folder);
        
        if (!deleteResult.success) {
          console.log(`⚠️  Aviso: Não foi possível deletar a pasta ${folder}: ${deleteResult.error}`);
        }
        
        results.processed.push(folder);
        console.log(`✅ Pasta ${folder} processada com sucesso!`);
        console.log(`🕐 Fim: ${new Date().toLocaleString('pt-BR')}`);
        
        // Aguardar um pouco antes da próxima pasta
        if (i < folders.length - 1) {
          console.log(`\n⏸️  Aguardando 10 segundos antes da próxima pasta...`);
          await new Promise(resolve => setTimeout(resolve, 10000));
        }
        
      } catch (error) {
        console.error(`💥 Erro ao processar pasta ${folder}: ${error.message}`);
        results.failed.push({ folder, error: error.message });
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
    console.log(`   - Tamanho total: ${results.totalSize} bytes`);
    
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
  .name('ccb-transfer')
  .description('Script para transferir CCBs em lote seguindo o fluxo de processamento')
  .version('1.0.0');

program
  .option('-d, --dev-bucket <bucket>', 'Bucket S3 de desenvolvimento')
  .option('-p, --prod-bucket <bucket>', 'Bucket S3 de produção')
  .option('--prefix <prefix>', 'Prefixo para filtrar pastas (ex: "ccbs/")')
  .option('--single-folder <folder>', 'Processar apenas uma pasta específica (ex: "batch-001/")')
  .option('--wait-time <minutes>', 'Tempo máximo de espera por pasta (padrão: 30)', '30')
  .option('--list-folders', 'Listar pastas disponíveis no bucket de desenvolvimento')
  .option('--dry-run', 'Simular o processo sem executar')
  .parse();

const options = program.opts();

// Função principal
async function main() {
  // Validar variáveis de ambiente
  const requiredEnvVars = [
    'DEV_AWS_ACCESS_KEY_ID',
    'DEV_AWS_SECRET_ACCESS_KEY',
    'DEV_AWS_SESSION_TOKEN',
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
  if (!options.devBucket) {
    console.error('❌ Bucket de desenvolvimento obrigatório');
    console.error('Uso: node transfer-ccb-batch.js --dev-bucket <bucket> [--prod-bucket <bucket>] [--single-folder <folder>] [--list-folders]');
    process.exit(1);
  }
  
  // Bucket de produção é obrigatório exceto para listar pastas
  if (!options.prodBucket && !options.listFolders) {
    console.error('❌ Bucket de produção obrigatório para processamento');
    console.error('Uso: node transfer-ccb-batch.js --dev-bucket <bucket> --prod-bucket <bucket> [--single-folder <folder>]');
    process.exit(1);
  }
  
  const maxWaitMinutes = parseInt(options.waitTime) || 30;
  
  // Modo de listar pastas
  if (options.listFolders) {
    if (!options.devBucket) {
      console.error('❌ Bucket de desenvolvimento obrigatório para listar pastas');
      console.error('Uso: node transfer-ccb-batch.js --dev-bucket <bucket> --list-folders');
      process.exit(1);
    }
    
    console.log('📋 Listando pastas disponíveis no bucket de desenvolvimento...\n');
    const folders = await listFolders(options.devBucket, options.prefix || '');
    
    if (folders.length > 0) {
      console.log('\n💡 Para processar uma pasta específica, use:');
      console.log('   node transfer-ccb-batch.js \\');
      console.log(`     --dev-bucket ${options.devBucket} \\`);
      console.log('     --prod-bucket ms-fgts-proposal-fgts-prd \\');
      console.log('     --single-folder "NOME_DA_PASTA/"');
      console.log('\n⚠️  IMPORTANTE: Use aspas duplas se o nome da pasta contiver espaços!');
    }
    
    return;
  }
  
  // Modo de processamento de pasta única
  if (options.singleFolder) {
    if (options.dryRun) {
      console.log('🔍 Modo de simulação ativado');
      console.log(`📋 Processamento de pasta única que seria executado:`);
      console.log(`   - Bucket origem: ${options.devBucket}`);
      console.log(`   - Bucket destino: ${options.prodBucket}`);
      console.log(`   - Pasta: ${options.singleFolder}`);
      console.log(`   - Tempo máximo de espera: ${maxWaitMinutes} minutos`);
      console.log('\nPara executar o processamento real, remova a flag --dry-run');
      return;
    }
    
    // Executar processamento de pasta única
    await processSingleFolder(
      options.devBucket,
      options.singleFolder,
      options.prodBucket,
      maxWaitMinutes
    );
    return;
  }
  
  // Modo de processamento em lote (padrão)
  if (options.dryRun) {
    console.log('🔍 Modo de simulação ativado');
    console.log(`📋 Processamento em lote que seria executado:`);
    console.log(`   - Bucket origem: ${options.devBucket}`);
    console.log(`   - Bucket destino: ${options.prodBucket}`);
    if (options.prefix) {
      console.log(`   - Prefixo: ${options.prefix}`);
    }
    console.log(`   - Tempo máximo de espera: ${maxWaitMinutes} minutos`);
    console.log('\nPara executar o processo real, remova a flag --dry-run');
    return;
  }
  
  // Executar processamento em lote
  await processAllFolders(
    options.devBucket,
    options.prodBucket,
    options.prefix || '',
    maxWaitMinutes
  );
}

// Função para gerar relatório final
async function generateFinalReport(operationType, results, options = {}) {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportFileName = `batch-transfer-report-${operationType}-${timestamp}.json`;
    
    const report = {
      timestamp: new Date().toISOString(),
      operationType: operationType,
      options: options,
      summary: {
        totalFiles: results.totalFiles || 0,
        processedFiles: results.processedFiles || 0,
        failedFiles: results.failedFiles || 0,
        stuckFiles: results.stuckFiles || 0,
        totalSize: results.totalSize || 0,
        totalSizeMB: results.totalSize ? (results.totalSize / 1024 / 1024).toFixed(2) : '0'
      },
      details: results,
      status: results.success ? 'SUCCESS' : 'FAILED'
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
  processAllFolders,
  processSingleFolder,
  transferFolder,
  waitForProcessing,
  deleteFolder,
  listFolders,
  saveStuckFilesToCSV,
  processBatchOfFiles,
  transferFilesFromBatch,
  generateFinalReport
};
