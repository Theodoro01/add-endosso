# Script de Download de Pastas S3

Este script permite baixar pastas completas do S3 para o seu computador local, útil para testar arquivos antes de processá-los.

## 🚀 Funcionalidades

- ✅ **Download de pastas completas** do S3 para local
- ✅ **Listagem de pastas** disponíveis no bucket
- ✅ **Manutenção de estrutura** de pastas ou estrutura plana
- ✅ **Progresso em tempo real** com logs detalhados
- ✅ **Tratamento de erros** robusto
- ✅ **Modo de simulação** (dry-run)
- ✅ **Suporte a credenciais temporárias** (Session Token)

## 📋 Pré-requisitos

- Node.js 14+ instalado
- Credenciais AWS configuradas (dev ou prod)
- Permissões de leitura no bucket S3

## 🛠️ Instalação

1. **Instalar dependências:**
```bash
npm install
```

2. **Configurar credenciais AWS:**
```bash
cp env.example .env
# Editar .env com suas credenciais
```

## 📖 Como Usar

### Listar Pastas Disponíveis

```bash
# Listar todas as pastas no bucket
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --list-folders

# Listar pastas com prefixo específico
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --prefix ccbs/ \
  --list-folders
```

### Download de Pasta Completa

```bash
# Download mantendo estrutura de pastas
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --prefix ccbs/batch-001/ \
  --local-path /Users/seu-usuario/downloads/batch-001
```

### Download com Estrutura Plana

```bash
# Download em estrutura plana (todos os arquivos na mesma pasta)
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --prefix ccbs/batch-001/ \
  --local-path /Users/seu-usuario/downloads/batch-001 \
  --flatten
```

### Modo de Simulação

```bash
# Simular download sem executar
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --prefix ccbs/batch-001/ \
  --local-path /Users/seu-usuario/downloads/batch-001 \
  --dry-run
```

## 🔧 Opções Disponíveis

| Opção | Descrição | Padrão |
|-------|-----------|--------|
| `-b, --bucket <bucket>` | Bucket S3 de origem | - |
| `-p, --prefix <prefix>` | Prefixo da pasta no S3 | - |
| `-l, --local-path <path>` | Caminho local para salvar | - |
| `--flatten` | Estrutura plana (sem pastas) | - |
| `--list-folders` | Listar pastas disponíveis | - |
| `--dry-run` | Simular sem executar | - |

## 📋 Exemplo de Execução

### Listando Pastas

```
📋 Listando pastas no S3: s3://meu-bucket-dev
✅ Encontradas 3 pastas

📁 Pastas disponíveis:
   1. ccbs/batch-001/
   2. ccbs/batch-002/
   3. ccbs/batch-003/
```

### Download de Pasta

```
🚀 Iniciando download da pasta S3...

📁 Origem: s3://meu-bucket-dev/ccbs/batch-001/
📁 Destino: /Users/seu-usuario/downloads/batch-001
📁 Estrutura: Mantida

📋 Listando arquivos no S3: s3://meu-bucket-dev/ccbs/batch-001/
✅ Encontrados 600 arquivos

📁 Iniciando download de 600 arquivos...

[1/600] Processando: ccbs/batch-001/ccb-001.pdf
  📥 Baixando: ccbs/batch-001/ccb-001.pdf
  ✅ Baixado: ccbs/batch-001/ccb-001.pdf (1024000 bytes) -> /Users/seu-usuario/downloads/batch-001/ccb-001.pdf

[2/600] Processando: ccbs/batch-001/ccb-002.pdf
  📥 Baixando: ccbs/batch-001/ccb-002.pdf
  ✅ Baixado: ccbs/batch-001/ccb-002.pdf (1024000 bytes) -> /Users/seu-usuario/downloads/batch-001/ccb-002.pdf

...

🎉 Download concluído!
📊 Resumo:
   - Total de arquivos: 600
   - Downloads bem-sucedidos: 600
   - Downloads com falha: 0
   - Tamanho total: 614400000 bytes

✅ Arquivos baixados com sucesso:
   - /Users/seu-usuario/downloads/batch-001/ccb-001.pdf (1024000 bytes)
   - /Users/seu-usuario/downloads/batch-001/ccb-002.pdf (1024000 bytes)
   ...
```

## 📁 Estruturas de Saída

### Estrutura Mantida (padrão)
```
/Users/seu-usuario/downloads/batch-001/
├── ccb-001.pdf
├── ccb-002.pdf
├── ccb-003.pdf
└── ...
```

### Estrutura Plana (--flatten)
```
/Users/seu-usuario/downloads/batch-001/
├── ccb-001.pdf
├── ccb-002.pdf
├── ccb-003.pdf
└── ...
```

## ⚠️ Pontos Importantes

### 1. **Credenciais AWS**
- O script usa credenciais de desenvolvimento por padrão
- Se não encontrar credenciais de dev, usa as de produção
- Suporta credenciais temporárias com Session Token

### 2. **Estrutura de Pastas**
- **Sem `--flatten`**: Mantém a estrutura relativa do S3
- **Com `--flatten`**: Todos os arquivos na mesma pasta local

### 3. **Criação de Diretórios**
- Cria automaticamente diretórios necessários
- Não sobrescreve arquivos existentes (a menos que seja o mesmo caminho)

### 4. **Tratamento de Erros**
- Se um arquivo falhar, continua com os próximos
- Mostra resumo detalhado no final
- Permite identificar problemas específicos

## 🔍 Casos de Uso

### 1. **Teste de CCBs**
```bash
# Baixar uma pasta de CCBs para testar localmente
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --prefix ccbs/batch-001/ \
  --local-path /Users/seu-usuario/test-ccbs
```

### 2. **Backup de Arquivos**
```bash
# Fazer backup de uma pasta importante
node download-s3-folder.js \
  --bucket meu-bucket-prod \
  --prefix documentos/2024/ \
  --local-path /Users/seu-usuario/backup-2024
```

### 3. **Análise de Arquivos**
```bash
# Baixar arquivos para análise local
node download-s3-folder.js \
  --bucket meu-bucket-dev \
  --prefix logs/erros/ \
  --local-path /Users/seu-usuario/analise-logs \
  --flatten
```

## 🛠️ Troubleshooting

### Erro de permissão
- Verifique se as credenciais AWS têm permissões de leitura
- Confirme se o bucket e prefixo existem

### Pasta não encontrada
- Use `--list-folders` para ver pastas disponíveis
- Verifique se o prefixo está correto (inclua `/` no final)

### Erro de espaço em disco
- Verifique espaço disponível antes do download
- Use `--dry-run` para estimar tamanho

### Download interrompido
- O script pode ser executado novamente
- Arquivos já baixados não serão sobrescritos

## 📞 Suporte

Se encontrar problemas:

1. **Execute com `--dry-run`** primeiro para verificar configuração
2. **Use `--list-folders`** para confirmar pastas disponíveis
3. **Verifique as credenciais AWS** no arquivo `.env`
4. **Confirme permissões** no bucket S3
5. **Monitore espaço em disco** disponível

## 🔄 Fluxo de Trabalho Recomendado

```
1. Listar pastas disponíveis
   ↓
2. Escolher pasta para download
   ↓
3. Simular download (--dry-run)
   ↓
4. Executar download real
   ↓
5. Verificar arquivos baixados
   ↓
6. Usar arquivos para teste/processamento
```

Este script facilita o download de pastas do S3 para análise local e testes! 🎉
