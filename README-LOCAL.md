# Script de Transferência de CCBs Locais - Fluxo de Endosso

Este script foi desenvolvido para transferir CCBs de uma pasta local no seu computador para o bucket S3 de produção, seguindo o mesmo fluxo de processamento sequencial.

## 🔄 Fluxo de Processamento

1. **Você** organiza as CCBs em pastas locais (separadas de 600 em 600)
2. **Script** executa o processo que:
   - Lista todas as pastas no diretório local
   - Transfere **uma pasta por vez** para o bucket de produção
   - **Aguarda** o processamento pela Lambda (verifica pasta "processed")
   - **Deleta** a pasta processada do bucket de produção
   - **Move** a pasta local para "processed" (opcional)
   - **Transfere** a próxima pasta
   - **Repete** até processar todas as pastas

## 🚀 Como Usar

### Configuração Inicial

1. **Instalar dependências:**
```bash
npm install
```

2. **Configurar credenciais AWS (apenas produção):**
```bash
cp env.example .env
# Editar .env apenas com credenciais de produção
```

### Estrutura de Pastas Local

Organize suas CCBs em pastas locais assim:
```
/Users/seu-usuario/ccbs/
├── batch-001/
│   ├── ccb-001.pdf
│   ├── ccb-002.pdf
│   └── ... (600 arquivos)
├── batch-002/
│   ├── ccb-601.pdf
│   ├── ccb-602.pdf
│   └── ... (600 arquivos)
└── batch-003/
    ├── ccb-1201.pdf
    └── ... (600 arquivos)
```

### Teste com uma pasta específica

```bash
node transfer-ccb-local.js \
  --local-path /Users/seu-usuario/ccbs \
  --prod-bucket meu-bucket-prod \
  --single-folder batch-001
```

### Uso Básico (todas as pastas)

```bash
node transfer-ccb-local.js \
  --local-path /Users/seu-usuario/ccbs \
  --prod-bucket meu-bucket-prod
```

### Com Organização no S3

```bash
node transfer-ccb-local.js \
  --local-path /Users/seu-usuario/ccbs \
  --prod-bucket meu-bucket-prod \
  --s3-prefix ccbs/
```

### Com Movimento Automático para "processed"

```bash
node transfer-ccb-local.js \
  --local-path /Users/seu-usuario/ccbs \
  --prod-bucket meu-bucket-prod \
  --move-processed
```

### Com Tempo de Espera Personalizado

```bash
node transfer-ccb-local.js \
  --local-path /Users/seu-usuario/ccbs \
  --prod-bucket meu-bucket-prod \
  --wait-time 45
```

### Modo de Simulação

```bash
node transfer-ccb-local.js \
  --local-path /Users/seu-usuario/ccbs \
  --prod-bucket meu-bucket-prod \
  --dry-run
```

## 🔧 Opções Disponíveis

| Opção | Descrição | Padrão |
|-------|-----------|--------|
| `-l, --local-path <path>` | Caminho da pasta local com as CCBs | - |
| `-p, --prod-bucket <bucket>` | Bucket S3 de produção | - |
| `--single-folder <folder>` | Processar apenas uma pasta específica | - |
| `--s3-prefix <prefix>` | Prefixo para organizar arquivos no S3 | - |
| `--wait-time <minutes>` | Tempo máximo de espera por pasta | 30 |
| `--move-processed` | Mover pastas processadas para subpasta "processed" | - |
| `--dry-run` | Simular o processo sem executar | - |

## 📋 Exemplo de Execução

```
🚀 Iniciando processamento de CCBs locais em lote...

📋 Listando pastas no diretório local: /Users/seu-usuario/ccbs
✅ Encontradas 3 pastas

📁 Pastas encontradas:
   1. batch-001
   2. batch-002
   3. batch-003

🔄 Processando 3 pastas uma por vez...

============================================================
📦 PROCESSANDO PASTA 1/3: batch-001
============================================================

🔄 Transferindo pasta local: batch-001
   📁 Caminho local: /Users/seu-usuario/ccbs/batch-001
   ☁️  Destino S3: s3://meu-bucket-prod/batch-001/

📁 Encontrados 600 arquivos na pasta local
  📥 Transferindo: ccb-001.pdf
  ✅ Transferido: ccb-001.pdf (1024000 bytes) -> batch-001/ccb-001.pdf
  ...
✅ Pasta batch-001 transferida com sucesso!
   - Arquivos transferidos: 600
   - Tamanho total: 614400000 bytes
   - Prefixo S3: batch-001/

⏳ Aguardando processamento da pasta: batch-001/
⏰ Tempo máximo de espera: 30 minutos
⏳ Aguardando... (30s)
⏳ Aguardando... (60s)
...
✅ Pasta batch-001/ foi processada!

🗑️  Deletando pasta processada do S3: batch-001/
📁 Deletando 600 arquivos da pasta S3
  ✅ Deletado do S3: batch-001/ccb-001.pdf
  ...
✅ Pasta batch-001/ deletada do S3 com sucesso!
   - Arquivos deletados: 600

📁 Pasta local movida para: /Users/seu-usuario/ccbs/processed/batch-001

✅ Pasta batch-001 processada com sucesso!

⏸️  Aguardando 10 segundos antes da próxima pasta...

============================================================
📦 PROCESSANDO PASTA 2/3: batch-002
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
   - batch-001
   - batch-002
   - batch-003
```

## ⚠️ Pontos Importantes

### 1. **Processamento Sequencial**
- O script processa **uma pasta por vez**
- Aguarda o processamento completo antes de passar para a próxima
- Evita sobrecarregar o sistema

### 2. **Detecção Automática de Tipos MIME**
- O script detecta automaticamente o tipo de arquivo
- Suporta PDF, imagens, documentos, planilhas, etc.
- Preserva metadados originais

### 3. **Organização no S3**
- Use `--s3-prefix` para organizar arquivos no S3
- Exemplo: `--s3-prefix ccbs/` cria `s3://bucket/ccbs/batch-001/`

### 4. **Limpeza Automática**
- Deleta automaticamente a pasta do S3 após processamento
- Opção de mover pasta local para "processed"
- Mantém organização local

### 5. **Tratamento de Erros**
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

### Estrutura Final Local (com --move-processed)
```
/Users/seu-usuario/ccbs/
├── processed/
│   ├── batch-001/  (processada)
│   ├── batch-002/  (processada)
│   └── batch-003/  (processada)
└── batch-004/      (aguardando processamento)
```

## 🛠️ Troubleshooting

### Pasta não processada no tempo limite
- Verifique se a Lambda está funcionando
- Aumente o tempo de espera com `--wait-time`
- Verifique logs da Lambda no CloudWatch

### Erro de permissão
- Confirme se as credenciais AWS têm permissões adequadas
- Verifique se o bucket existe e é acessível

### Pasta local não encontrada
- Verifique se o caminho está correto
- Use caminho absoluto para evitar problemas
- Confirme se as pastas foram criadas corretamente

### Erro de leitura de arquivo
- Verifique se os arquivos não estão corrompidos
- Confirme se há permissões de leitura na pasta
- Verifique se há espaço suficiente no disco

## 📞 Suporte

Se encontrar problemas:

1. **Execute em modo dry-run** primeiro para verificar a configuração
2. **Verifique as credenciais AWS** no arquivo `.env`
3. **Confirme o caminho da pasta local** está correto
4. **Monitore o CloudWatch** para verificar se a Lambda está funcionando
5. **Verifique os logs** do script para identificar problemas específicos

## 🔄 Fluxo Completo

```
Pasta Local (você organiza CCBs)
    ↓
Script lista pastas locais
    ↓
Para cada pasta:
    ↓
1. Transfere pasta local para S3 PROD
    ↓
2. Aguarda processamento (Lambda)
    ↓
3. Verifica pasta "processed" no S3
    ↓
4. Deleta pasta do S3 PROD
    ↓
5. Move pasta local para "processed" (opcional)
    ↓
6. Próxima pasta
    ↓
Repete até processar todas
```

## 💡 Dicas de Uso

### Organização Local
- Use nomes de pastas consistentes (ex: `batch-001`, `batch-002`)
- Mantenha 600 arquivos por pasta conforme especificação
- Use `--move-processed` para manter histórico local

### Performance
- Para muitos arquivos, considere usar SSD
- Monitore uso de memória durante transferência
- Use `--wait-time` adequado para sua Lambda

### Segurança
- Mantenha as credenciais AWS seguras
- Use IAM roles quando possível
- Monitore logs de acesso ao S3

Este script automatiza completamente o processo de transferência de CCBs locais, seguindo o mesmo fluxo robusto do script S3-to-S3! 🎉
