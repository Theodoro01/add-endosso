# Script de Transferência CCB - Atualizado

## 📋 Visão Geral

Este script transfere documentos CCB (Certidão de Crédito Bancário) do bucket de desenvolvimento para o bucket de produção, seguindo um fluxo específico:

1. **Transferência**: Arquivos são transferidos de `dev-bucket/ccbs/Pasta X/` para `prod-bucket/endossoContracts/CCB/`
2. **Processamento**: Lambda processa os arquivos e os move para `prod-bucket/processed/Pasta X/`
3. **Deleção**: Após processamento, arquivos são deletados de `prod-bucket/endossoContracts/CCB/`

## 🔄 Fluxo de Trabalho

```
DEV Bucket: ccbs/Pasta 1/file1.pdf
           ccbs/Pasta 1/file2.pdf
           ccbs/Pasta 2/file3.pdf

    ↓ (Transferência)

PROD Bucket: endossoContracts/CCB/file1.pdf
            endossoContracts/CCB/file2.pdf
            endossoContracts/CCB/file3.pdf

    ↓ (Lambda Processa)

PROD Bucket: processed/Pasta 1/file1.pdf
            processed/Pasta 1/file2.pdf
            processed/Pasta 2/file3.pdf

    ↓ (Deleção)

PROD Bucket: endossoContracts/CCB/ (vazio)
```

## 🚀 Uso

### 1. Listar Pastas Disponíveis

```bash
node transfer-ccb-batch.js \
  --dev-bucket ms-fgts-proposal-fgts-dev \
  --list-folders
```

### 2. Processar Pasta Única (Teste)

```bash
# Pasta sem espaços
node transfer-ccb-batch.js \
  --dev-bucket ms-fgts-proposal-fgts-dev \
  --prod-bucket ms-fgts-proposal-fgts-prd \
  --single-folder ccbs/pasta-teste/

# Pasta COM espaços (use aspas)
node transfer-ccb-batch.js \
  --dev-bucket ms-fgts-proposal-fgts-dev \
  --prod-bucket ms-fgts-proposal-fgts-prd \
  --single-folder "ccbs/Pasta 1/"
```

### 3. Simular Processamento

```bash
node transfer-ccb-batch.js \
  --dev-bucket ms-fgts-proposal-fgts-dev \
  --prod-bucket ms-fgts-proposal-fgts-prd \
  --single-folder "ccbs/Pasta 1/" \
  --dry-run
```

### 4. Processar Todas as Pastas

```bash
node transfer-ccb-batch.js \
  --dev-bucket ms-fgts-proposal-fgts-dev \
  --prod-bucket ms-fgts-proposal-fgts-prd
```

## ⚙️ Opções

| Opção | Descrição | Obrigatório |
|-------|-----------|-------------|
| `--dev-bucket` | Bucket de desenvolvimento | Sim |
| `--prod-bucket` | Bucket de produção | Sim (exceto para --list-folders) |
| `--single-folder` | Processar apenas uma pasta específica | Não |
| `--list-folders` | Listar pastas disponíveis | Não |
| `--dry-run` | Simular sem executar | Não |
| `--max-wait` | Tempo máximo de espera em minutos (padrão: 30) | Não |

## 📁 Estrutura de Pastas

### Bucket de Desenvolvimento
```
ms-fgts-proposal-fgts-dev/
├── ccbs/
│   ├── Pasta 1/
│   │   ├── file1.pdf
│   │   └── file2.pdf
│   └── Pasta 2/
│       ├── file3.pdf
│       └── file4.pdf
```

### Bucket de Produção (Durante Processamento)
```
ms-fgts-proposal-fgts-prd/
├── endossoContracts/
│   └── CCB/
│       ├── file1.pdf
│       ├── file2.pdf
│       ├── file3.pdf
│       └── file4.pdf
└── processed/
    ├── Pasta 1/
    │   ├── file1.pdf
    │   └── file2.pdf
    └── Pasta 2/
        ├── file3.pdf
        └── file4.pdf
```

## ⚠️ Pontos Importantes

1. **Nomes de Pastas**: Use aspas duplas se o nome contiver espaços
2. **Estrutura de Produção**: Arquivos são salvos em `endossoContracts/CCB/` sem incluir o nome da pasta original
3. **Processamento Sequencial**: Uma pasta por vez, aguardando processamento antes da próxima
4. **Monitoramento**: Acompanhe o CloudWatch durante o processamento
5. **Metadata**: Informações originais são preservadas nos metadados dos arquivos

## 🔧 Configuração

Configure as variáveis de ambiente no arquivo `.env`:

```env
# Desenvolvimento
DEV_AWS_ACCESS_KEY_ID=your_dev_access_key
DEV_AWS_SECRET_ACCESS_KEY=your_dev_secret_key
DEV_AWS_SESSION_TOKEN=your_dev_session_token
DEV_AWS_REGION=us-east-1

# Produção
PROD_AWS_ACCESS_KEY_ID=your_prod_access_key
PROD_AWS_SECRET_ACCESS_KEY=your_prod_secret_key
PROD_AWS_SESSION_TOKEN=your_prod_session_token
PROD_AWS_REGION=us-east-1
```

## 📊 Exemplo de Saída

```
🚀 Iniciando processamento de pasta única: ccbs/Pasta 1/

🔍 Verificando se a pasta ccbs/Pasta 1/ existe...
✅ Pasta ccbs/Pasta 1/ encontrada com 2 arquivos

📁 Transferindo pasta: ccbs/Pasta 1/
  ✅ Transferido: ccbs/Pasta 1/file1.pdf (1024 bytes)
  ✅ Transferido: ccbs/Pasta 1/file2.pdf (2048 bytes)

✅ Pasta ccbs/Pasta 1/ transferida com sucesso!
   - Arquivos transferidos: 2
   - Tamanho total: 3072 bytes

⏳ Aguardando processamento da pasta: ccbs/Pasta 1/
⏰ Tempo máximo de espera: 30 minutos
⏳ Aguardando... (30s)
⏳ Aguardando... (60s)
✅ Pasta ccbs/Pasta 1/ foi processada!

🗑️  Deletando pasta processada: ccbs/Pasta 1/
📁 Deletando 2 arquivos da pasta endossoContracts/CCB/
  ✅ Deletado: endossoContracts/CCB/file1.pdf
  ✅ Deletado: endossoContracts/CCB/file2.pdf

✅ Pasta endossoContracts/CCB/ deletada com sucesso!
   - Arquivos deletados: 2

✅ Processamento concluído com sucesso!
```

## 🛠️ Troubleshooting

### Erro: "Pasta não encontrada"
- Verifique se o nome da pasta está correto
- Use `--list-folders` para ver as pastas disponíveis
- Use aspas se o nome contiver espaços

### Erro: "Tempo limite excedido"
- Verifique se a Lambda está funcionando
- Aumente o `--max-wait` se necessário
- Verifique os logs do CloudWatch

### Erro: "Credenciais inválidas"
- Verifique as variáveis de ambiente
- Confirme se o Session Token não expirou
- Teste as credenciais com AWS CLI
