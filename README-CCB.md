# Script de Transferência de CCBs - Fluxo de Endosso

Este script foi desenvolvido especificamente para o fluxo de processamento de CCBs (Certidão de Crédito Bancário) para endosso, seguindo o processo descrito pelo funcionário anterior.

## 🔄 Fluxo de Processamento

1. **Ribamar** coloca CCBs no bucket de **desenvolvimento** (separadas de 600 em 600 em pastas)
2. **Você** executa o script que:
   - Lista todas as pastas no bucket de desenvolvimento
   - Transfere **uma pasta por vez** para o bucket de produção
   - **Aguarda** o processamento pela Lambda (verifica pasta "processed")
   - **Deleta** a pasta processada do bucket de produção
   - **Transfere** a próxima pasta
   - **Repete** até processar todas as pastas

## 🚀 Como Usar

### Configuração Inicial

1. **Instalar dependências:**
```bash
npm install
```

2. **Configurar credenciais AWS:**
```bash
cp env.example .env
# Editar .env com suas credenciais
```

### Teste com uma pasta específica

```bash
node transfer-ccb-batch.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --single-folder batch-001/
```

### Uso Básico (todas as pastas)

```bash
node transfer-ccb-batch.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod
```

### Com Filtro de Pasta

```bash
node transfer-ccb-batch.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --prefix ccbs/
```

### Com Tempo de Espera Personalizado

```bash
node transfer-ccb-batch.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --wait-time 45
```

### Modo de Simulação

```bash
node transfer-ccb-batch.js \
  --dev-bucket meu-bucket-dev \
  --prod-bucket meu-bucket-prod \
  --dry-run
```

## 🔧 Opções Disponíveis

| Opção | Descrição | Padrão |
|-------|-----------|--------|
| `-d, --dev-bucket <bucket>` | Bucket S3 de desenvolvimento | - |
| `-p, --prod-bucket <bucket>` | Bucket S3 de produção | - |
| `--single-folder <folder>` | Processar apenas uma pasta específica | - |
| `--prefix <prefix>` | Filtrar pastas por prefixo | - |
| `--wait-time <minutes>` | Tempo máximo de espera por pasta | 30 |
| `--dry-run` | Simular o processo sem executar | - |

## 📋 Exemplo de Execução

```
🚀 Iniciando processamento de CCBs em lote...

📋 Listando pastas no bucket: meu-bucket-dev
✅ Encontradas 3 pastas

📁 Pastas encontradas:
   1. ccbs/batch-001/
   2. ccbs/batch-002/
   3. ccbs/batch-003/

🔄 Processando 3 pastas uma por vez...

============================================================
📦 PROCESSANDO PASTA 1/3: ccbs/batch-001/
============================================================

🔄 Transferindo pasta: ccbs/batch-001/
📁 Encontrados 600 arquivos na pasta
  📥 Transferindo: ccbs/batch-001/ccb-001.pdf
  ✅ Transferido: ccbs/batch-001/ccb-001.pdf (1024000 bytes)
  ...
✅ Pasta ccbs/batch-001/ transferida com sucesso!
   - Arquivos transferidos: 600
   - Tamanho total: 614400000 bytes

⏳ Aguardando processamento da pasta: ccbs/batch-001/
⏰ Tempo máximo de espera: 30 minutos
⏳ Aguardando... (30s)
⏳ Aguardando... (60s)
...
✅ Pasta ccbs/batch-001/ foi processada!

🗑️  Deletando pasta processada: ccbs/batch-001/
📁 Deletando 600 arquivos da pasta
  ✅ Deletado: ccbs/batch-001/ccb-001.pdf
  ...
✅ Pasta ccbs/batch-001/ deletada com sucesso!
   - Arquivos deletados: 600

✅ Pasta ccbs/batch-001/ processada com sucesso!

⏸️  Aguardando 10 segundos antes da próxima pasta...

============================================================
📦 PROCESSANDO PASTA 2/3: ccbs/batch-002/
============================================================
...

============================================================
🎉 PROCESSAMENTO CONCLUÍDO!
============================================================
📊 Resumo:
   - Total de pastas: 3
   - Pastas processadas: 3
   - Pastas com falha: 0
   - Total de arquivos: 1800
   - Tamanho total: 1843200000 bytes

✅ Pastas processadas com sucesso:
   - ccbs/batch-001/
   - ccbs/batch-002/
   - ccbs/batch-003/
```

## ⚠️ Pontos Importantes

### 1. **Processamento Sequencial**
- O script processa **uma pasta por vez**
- Aguarda o processamento completo antes de passar para a próxima
- Evita sobrecarregar o sistema

### 2. **Verificação de Processamento**
- O script verifica se a pasta foi processada procurando por arquivos na pasta "processed"
- Aguarda até o tempo limite configurado (padrão: 30 minutos)
- Se não for processada no tempo limite, marca como falha e continua

### 3. **Limpeza Automática**
- Após o processamento, deleta automaticamente a pasta do bucket de produção
- Libera espaço e evita acúmulo de arquivos

### 4. **Tratamento de Erros**
- Se uma pasta falhar, o script continua com a próxima
- Mostra resumo detalhado no final
- Permite identificar problemas específicos

## 🔍 Monitoramento

### CloudWatch
- Acompanhe os logs da Lambda no CloudWatch
- Verifique se o processamento está funcionando corretamente
- Monitore métricas de performance

### Logs do Script
- O script fornece logs detalhados de cada etapa
- Mostra progresso em tempo real
- Indica sucessos e falhas claramente

## 🛠️ Troubleshooting

### Pasta não processada no tempo limite
- Verifique se a Lambda está funcionando
- Aumente o tempo de espera com `--wait-time`
- Verifique logs da Lambda no CloudWatch

### Erro de permissão
- Confirme se as credenciais AWS têm permissões adequadas
- Verifique se os buckets existem e são acessíveis

### Pasta não encontrada
- Verifique se o prefixo está correto
- Confirme se as pastas foram criadas no bucket de desenvolvimento

## 📞 Suporte

Se encontrar problemas:

1. **Execute em modo dry-run** primeiro para verificar a configuração
2. **Verifique as credenciais AWS** no arquivo `.env`
3. **Confirme os nomes dos buckets** estão corretos
4. **Monitore o CloudWatch** para verificar se a Lambda está funcionando
5. **Verifique os logs** do script para identificar problemas específicos

## 🔄 Fluxo Completo

```
Bucket DEV (Ribamar coloca CCBs)
    ↓
Script lista pastas
    ↓
Para cada pasta:
    ↓
1. Transfere pasta para PROD
    ↓
2. Aguarda processamento (Lambda)
    ↓
3. Verifica pasta "processed"
    ↓
4. Deleta pasta do PROD
    ↓
5. Próxima pasta
    ↓
Repete até processar todas
```

Este script automatiza completamente o processo que antes era manual, garantindo que cada pasta seja processada corretamente antes de passar para a próxima. 🎉
