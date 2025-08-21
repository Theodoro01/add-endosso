# 📋 Novos Scripts - Guia de Uso

## 🗑️ Arquivos Removidos

Os seguintes arquivos de debug e teste foram removidos:
- `analyze-lambda-issues.js`
- `debug-failing-documents.js`
- `debug-specific-document.js`
- `debug-all-files.js`
- `debug-processed-check.js`
- `debug-check-logic.js`
- `test-validation.js`
- `test-fixed-logic.js`
- `test-timeout-feature.js`
- `como-usar-timeout.md`

## 🆕 Novos Scripts Criados

### 1️⃣ `check-processed-status.js` - Verificar Status de Processamento

**O que faz:**
- Verifica todos os arquivos na sua pasta `downloads`
- Compara com os arquivos processados no S3 (`processed/CCB/`)
- Gera 2 arquivos CSV: `processed-files.csv` e `stuck-files.csv`

**Como usar:**
```bash
node check-processed-status.js --local-path "/Users/theodorovieira/Projetos-Theo/downloads"
```

**Saída:**
```
🚀 Iniciando verificação de status de processamento...

📁 Verificando pasta 1/10: batch-001
   📄 20 arquivos encontrados
   ✅ 01171779119_Contrato Assinado_xxx.pdf (01171779119) - PROCESSADO
   ❌ 01171374305_Contrato Assinado_xxx.pdf (01171374305) - TRAVADO

📄 Salvando resultados em CSV...
✅ Arquivos processados salvos: processed-files.csv
✅ Arquivos travados salvos: stuck-files.csv

🎉 VERIFICAÇÃO CONCLUÍDA!
📊 Resumo:
   - Total de pastas verificadas: 10
   - Arquivos processados: 150
   - Arquivos travados: 25
```

**Arquivos CSV gerados:**

`processed-files.csv`:
```csv
folder_name,file_name,document_number,reservation_id,status,timestamp
batch-001,01171779119_Contrato Assinado_xxx.pdf,01171779119,62c514a5-fe4b-4b27-9500-1d4ee4133c59,processed,2024-01-15T10:30:00.000Z
```

`stuck-files.csv`:
```csv
folder_name,file_name,document_number,reservation_id,status,timestamp
batch-001,01171374305_Contrato Assinado_xxx.pdf,01171374305,676349c8-d505-4f2b-a880-6f728cb80e49,stuck,2024-01-15T10:30:00.000Z
```

### 2️⃣ `download-processed-ccb.js` - Baixar Pasta processed/CCB/

**O que faz:**
- Baixa todos os arquivos da pasta `processed/CCB/` do S3 de produção
- Salva localmente em uma pasta especificada

**Como usar:**
```bash
# Baixar para pasta padrão (./downloaded-ccb)
node download-processed-ccb.js

# Baixar para pasta específica
node download-processed-ccb.js --output-path "/Users/theodorovieira/Downloads/ccb-processados"
```

**Saída:**
```
🚀 Iniciando download da pasta processed/CCB/...

🔍 Listando arquivos em processed/CCB/...
✅ Encontrados 500 arquivos em processed/CCB/

📥 Iniciando download de 500 arquivos...

📥 Baixando 1/500: 01171779119_Contrato Assinado_xxx.pdf
   ✅ Baixado: 01171779119_Contrato Assinado_xxx.pdf (2.45 MB)

🎉 DOWNLOAD CONCLUÍDO!
📊 Resumo:
   - Total de arquivos no S3: 500
   - Arquivos baixados com sucesso: 500
   - Erros no download: 0
   - Tamanho total baixado: 1.2 GB
   - Pasta de destino: ./downloaded-ccb
```

## 🔄 Fluxo de Trabalho Recomendado

### Passo 1: Verificar Status
```bash
node check-processed-status.js --local-path "/Users/theodorovieira/Projetos-Theo/downloads"
```

### Passo 2: Analisar Resultados
- Abrir `processed-files.csv` - arquivos que foram processados com sucesso
- Abrir `stuck-files.csv` - arquivos que travaram

### Passo 3: Baixar Arquivos Processados (opcional)
```bash
node download-processed-ccb.js --output-path "/Users/theodorovieira/Downloads/ccb-processados"
```

### Passo 4: Reprocessar Arquivos Travados (se necessário)
```bash
# Deletar arquivos travados do S3
node delete-specific-proposals.js --confirm

# Reprocessar pastas específicas
node transfer-ccb-local.js --local-path "/Users/theodorovieira/Projetos-Theo/downloads" --prod-bucket ms-fgts-proposal-fgts-prd --single-folder "batch-001"
```

## 📊 Estrutura dos Arquivos CSV

### Campos dos CSVs:
- `folder_name`: Nome da pasta local
- `file_name`: Nome completo do arquivo
- `document_number`: Número do documento (CPF)
- `reservation_id`: ID da reserva
- `status`: `processed` ou `stuck`
- `timestamp`: Data/hora da verificação

## 💡 Dicas de Uso

1. **Execute primeiro o check**: Sempre verifique o status antes de fazer qualquer ação
2. **Analise os CSVs**: Use Excel ou similar para analisar os resultados
3. **Baixe apenas se necessário**: O download pode ser grande, baixe só se precisar
4. **Reprocesse com cuidado**: Use o script de deleção antes de reprocessar

## 🎯 Benefícios

- **Visibilidade completa**: Você sabe exatamente o que foi processado e o que travou
- **Reprocessamento preciso**: Pode reprocessar apenas os arquivos problemáticos
- **Backup local**: Pode baixar todos os arquivos processados se necessário
- **Organização**: CSVs organizados facilitam a análise
