# Script de Transferência S3

Este script Node.js permite transferir arquivos entre buckets S3 de diferentes ambientes (desenvolvimento e produção).

## 🚀 Funcionalidades

- ✅ Download de arquivos do S3 de desenvolvimento
- ✅ Upload de arquivos para o S3 de produção
- ✅ **Transferência em lote de todos os arquivos**
- ✅ **Listagem automática de arquivos do bucket**
- ✅ **Filtro por prefixo de pastas**
- ✅ **Opção de manter ou não a estrutura de pastas**
- ✅ Verificação de existência de arquivos
- ✅ Preservação de metadados e content-type
- ✅ Modo de simulação (dry-run)
- ✅ Tratamento de erros robusto
- ✅ Interface de linha de comando intuitiva
- ✅ Logs detalhados do processo

## 📋 Pré-requisitos

- Node.js 14+ instalado
- Credenciais AWS configuradas para ambos os ambientes
- Permissões de leitura no bucket de desenvolvimento
- Permissões de escrita no bucket de produção

## 🛠️ Instalação

1. Clone ou baixe os arquivos do projeto
2. Instale as dependências:

```bash
npm install
```

3. Configure as variáveis de ambiente:

```bash
cp env.example .env
```

4. Edite o arquivo `.env` com suas credenciais AWS:

```env
# Configurações AWS para ambiente de desenvolvimento
DEV_AWS_ACCESS_KEY_ID=your_dev_access_key_id
DEV_AWS_SECRET_ACCESS_KEY=your_dev_secret_access_key
DEV_AWS_SESSION_TOKEN=your_dev_session_token  # Obrigatório para credenciais temporárias
DEV_AWS_REGION=us-east-1

# Configurações AWS para ambiente de produção
PROD_AWS_ACCESS_KEY_ID=your_prod_access_key_id
PROD_AWS_SECRET_ACCESS_KEY=your_prod_secret_access_key
PROD_AWS_SESSION_TOKEN=your_prod_session_token  # Obrigatório para credenciais temporárias
PROD_AWS_REGION=us-east-1
```

**Nota:** Se você está usando credenciais temporárias (AWS STS), o `SESSION_TOKEN` é obrigatório. Para credenciais permanentes, você pode omitir essa linha.

## 📖 Como usar

### Transferência de arquivo único

```bash
node transfer-s3.js \
  --dev-bucket meu-bucket-dev \
  --dev-key caminho/para/arquivo.pdf \
  --prod-bucket meu-bucket-prod
```

### Transferência de todos os arquivos

```bash
node transfer-s3.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --all
```

### Transferência com filtro por pasta

```bash
node transfer-s3.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --all \
  --prefix documentos/
```

### Transferência sem manter estrutura de pastas

```bash
node transfer-s3.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --all \
  --prefix uploads/ \
  --flat
```

### Modo de simulação (dry-run)

```bash
node transfer-s3.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --all \
  --dry-run
```

### Usando npm scripts

```bash
# Instalar dependências
npm install

# Executar transferência
npm start -- --dev-bucket meu-bucket-dev --dev-key arquivo.pdf --prod-bucket meu-bucket-prod
```

## 🔧 Opções disponíveis

| Opção | Descrição | Obrigatório |
|-------|-----------|-------------|
| `-d, --dev-bucket <bucket>` | Bucket S3 de desenvolvimento | ✅ |
| `-p, --prod-bucket <bucket>` | Bucket S3 de produção | ✅ |
| `-k, --dev-key <key>` | Chave do arquivo no bucket de desenvolvimento | ❌* |
| `-o, --prod-key <key>` | Chave do arquivo no bucket de produção | ❌ |
| `--all` | Transferir todos os arquivos do bucket | ❌ |
| `--prefix <prefix>` | Filtrar arquivos por prefixo (ex: "documentos/") | ❌ |
| `--flat` | Não manter estrutura de pastas (apenas com --all) | ❌ |
| `--dry-run` | Simular a transferência sem executar | ❌ |

*Obrigatório apenas para transferência de arquivo único

## 📝 Exemplos de uso

### Transferir todos os arquivos de um bucket

```bash
node transfer-s3.js \
  --dev-bucket documentos-dev \
  --prod-bucket documentos-prod \
  --all
```

### Transferir apenas arquivos de uma pasta específica

```bash
node transfer-s3.js \
  --dev-bucket documentos-dev \
  --prod-bucket documentos-prod \
  --all \
  --prefix relatorios/
```

### Transferir arquivos sem manter estrutura de pastas

```bash
node transfer-s3.js \
  --dev-bucket uploads-dev \
  --prod-bucket uploads-prod \
  --all \
  --prefix temp/ \
  --flat
```

### Transferir um arquivo específico

```bash
node transfer-s3.js \
  --dev-bucket documentos-dev \
  --dev-key relatorios/relatorio-mensal.pdf \
  --prod-bucket documentos-prod
```

### Verificar se a transferência funcionaria

```bash
node transfer-s3.js \
  --dev-bucket dados-dev \
  --prod-bucket dados-prod \
  --all \
  --dry-run
```

## 🔍 Logs e saída

O script fornece logs detalhados durante a execução:

**Transferência de arquivo único:**
```
🚀 Iniciando transferência de arquivo entre ambientes S3...

📥 Fazendo download do arquivo: relatorio.pdf do bucket: meu-bucket-dev
✅ Download concluído. Tamanho: 1024000 bytes

📤 Fazendo upload do arquivo: relatorio.pdf para o bucket: meu-bucket-prod
✅ Upload concluído com sucesso!

🎉 Transferência concluída com sucesso!
📊 Resumo:
   - Origem: s3://meu-bucket-dev/relatorio.pdf
   - Destino: s3://meu-bucket-prod/relatorio.pdf
   - Tamanho: 1024000 bytes
```

**Transferência em lote:**
```
🚀 Iniciando transferência de todos os arquivos entre ambientes S3...

📋 Listando arquivos do bucket: meu-bucket-dev
✅ Encontrados 5 arquivos no bucket

📁 Iniciando transferência de 5 arquivos...

[1/5] Transferindo: documentos/relatorio1.pdf
📥 Fazendo download do arquivo: documentos/relatorio1.pdf do bucket: meu-bucket-dev
✅ Download concluído. Tamanho: 1024000 bytes
📤 Fazendo upload do arquivo: documentos/relatorio1.pdf para o bucket: meu-bucket-prod
✅ Upload concluído com sucesso!
✅ Sucesso: documentos/relatorio1.pdf -> documentos/relatorio1.pdf (1024000 bytes)

[2/5] Transferindo: documentos/relatorio2.pdf
...

🎉 Transferência em lote concluída!
📊 Resumo:
   - Total de arquivos: 5
   - Transferências bem-sucedidas: 5
   - Transferências com falha: 0
   - Tamanho total transferido: 5120000 bytes
```

## ⚠️ Tratamento de erros

O script trata automaticamente os seguintes cenários:

- ❌ Arquivo não encontrado no bucket de desenvolvimento
- ❌ Credenciais AWS inválidas ou ausentes
- ❌ Permissões insuficientes nos buckets
- ❌ Problemas de conectividade com AWS
- ❌ Parâmetros obrigatórios não fornecidos

## 🔒 Segurança

- As credenciais AWS são lidas de variáveis de ambiente
- O arquivo `.env` deve ser adicionado ao `.gitignore`
- O script não armazena credenciais em logs
- **Suporte a credenciais temporárias (AWS STS)** com Session Token
- Recomenda-se usar IAM roles ou credenciais temporárias
- **Importante:** Credenciais temporárias expiram automaticamente, aumentando a segurança

## 🧪 Testando

Para testar o script sem executar transferências reais:

1. Use o modo `--dry-run` para simular a operação
2. Verifique se as credenciais estão corretas
3. Teste com arquivos pequenos primeiro

## 📄 Licença

MIT License - veja o arquivo LICENSE para detalhes.

## 🤝 Contribuição

1. Faça um fork do projeto
2. Crie uma branch para sua feature
3. Commit suas mudanças
4. Push para a branch
5. Abra um Pull Request

## 📞 Suporte

Se encontrar problemas ou tiver dúvidas:

1. Verifique se todas as variáveis de ambiente estão configuradas
2. Confirme se as credenciais AWS têm as permissões necessárias
3. Teste com o modo `--dry-run` primeiro
4. Verifique os logs de erro para mais detalhes
