# Zoom PDV — Aventura Horto

PWA de PDV **offline-first** integrado ao ERP **GestãoClick**, para venda de produtos da Zoom Aventura Horto.

- **Sem internet:** o app abre normalmente (PWA instalado), o catálogo vem do IndexedDB e as vendas ficam em fila local até a rede voltar.
- **Sem NF-e e sem maquininha:** registra venda + forma de pagamento no GestãoClick.
- **Impressão:** termo de consentimento em A4 via `window.print()` (qualquer impressora instalada).
- **Sem dados do cliente:** vendas usam um cliente genérico "Consumidor" resolvido automaticamente.
- **Aparência:** tema claro por padrão; botão de sol/lua no cabeçalho alterna o tema escuro e salva a escolha neste dispositivo.

## Arquitetura

```
Tablet/PC (PWA — React+Vite, IndexedDB)
   └─ HTTPS → Firebase Hosting (zoom-aventura.web.app)
        └─ rewrite /api/** → Cloud Function (Node, Express)
             ├─ proxy autenticado → api.gestaoclick.com
             ├─ Firestore: sales (auditoria + dedupe), cache (catálogo), config
             └─ job agendado (15 min) reenvia vendas pendentes
```

## Estrutura

- `web/` — PWA: React 19 + Vite + Tailwind 4 + Dexie (IndexedDB) + Zustand + vite-plugin-pwa
- `functions/` — Cloud Functions v2 (Node 20, Express): rotas `/api`, cliente GestãoClick, outbox/retry
- `functions/scripts/smoke.mjs` — teste somente-leitura dos endpoints do GestãoClick
- `firebase.json`, `firestore.rules` (deny-all: só Functions acessa), `.firebaserc` (`zoom-aventura`)

## Configuração

### 1. Credenciais (`functions/.env`)

```
GC_ACCESS_TOKEN=...       # ERP > Meus aplicativos > API > Token
GC_SECRET_TOKEN=...
PDV_API_KEY=...           # segredo compartilhado (header X-PDV-Key)
```

`web/.env`: `VITE_API_URL` (vazio em produção; `https://zoom-aventura.web.app` para dev local sem emulador) e `VITE_PDV_KEY` (mesma da function, embutida no build — opcional, o operador também pode digitar em Config).

### 2. Plano Blaze

Cloud Functions exige plano **Blaze** no projeto `zoom-aventura`:
https://console.firebase.google.com/project/zoom-aventura/usage/details
(custo efetivo ~zero nessa escala; pede cartão apenas como garantia)

### 3. Deploy

```bash
firebase login            # se necessário
npm run deploy            # build web + functions e publica tudo
```

Depois acesse `https://zoom-aventura.web.app` e instale o PWA (ícone ⊕ na barra de endereço).

## Desenvolvimento

```bash
npm run dev                           # frontend na raiz (usa VITE_API_URL do web/.env)
firebase emulators:start              # opcional: emuladores locais
```

Builds: `npm run build` (raiz) compila `web/` e `functions/`.

## Como funciona o offline

- **Catálogo:** `/api/catalog` busca produtos, variações e serviços com preço no GestãoClick, grava cache no Firestore e devolve ao PWA, que grava em Dexie. Em Config, selecione os itens vendidos no Horto e salve a lista compartilhada; sem seleção salva, o PDV sugere serviços com preço e oculta produtos físicos. Se o GestãoClick estiver fora, a Function devolve o último cache; se o dispositivo estiver sem rede, usa o Dexie.
- **Venda:** sempre gravada primeiro no IndexedDB (`status: pending`). O sync engine (evento `online` + intervalo 30s) envia para `/api/sales` com `client_uuid` — a Function deduplica por esse uuid, cria a venda no GestãoClick e registra auditoria em `sales/{uuid}`.
- **GestãoClick fora:** a Function aceita a venda como `pending` no Firestore e o job `retryPending` reenvia a cada 15 min — o dispositivo marca `server_pending` e não retenta.
- **Impressão:** 100% local, funciona offline.

## Configuração inicial no app (tela Config)

1. Conferir **Situação da venda** (auto-detecta "Concretizada"; ajustável).
2. Conferir **Loja** (se não configurada, a Function usa automaticamente a loja Zoom Aventura Horto).
3. Editar o **texto do termo de consentimento** (revisão jurídica recomendada).
4. **Sincronizar** o catálogo e selecionar os serviços e produtos vendidos no Horto; **Salvar seleção** compartilha o filtro com os demais dispositivos.

## API GestãoClick (notas)

- Base `https://api.gestaoclick.com`, headers `access-token` + `secret-access-token`.
- Listas paginam via `?pagina=N` (`meta.proxima_pagina`); itens aninhados usam wrapper (`{produto:{...}}`, `{pagamento:{...}}`, `{variacao:{...}}`, `{FormasPagamento:{...}}`).
- Busca de cliente: `GET /clientes?nome=...`.
- Venda PDV: `POST /vendas` com `tipo:"produto"` ou `tipo:"servico"`, `cliente_id`, `situacao_id`, `condicao_pagamento:"a_vista"`, `produtos`, `servicos` e `pagamentos` embutidos.
- Produtos com variação são "achatados" no catálogo local (uma linha por variação, com `variacao_id`).
- Se o POST com `pagamentos` embutidos falhar num formato inesperado, o código tenta sem eles e registra um warning na auditoria.

## Limitações conhecidas

- Vendas offline simultâneas em 2+ dispositivos podem exceder estoque (o GestãoClick valida na sincronização).
- `PDV_API_KEY` é um segredo compartilhado simples — para proteção real contra abuso, ative **Firebase App Check**.
- O logo do cabeçalho, o favicon e os ícones instaláveis do PWA usam `web/public/zoom.png`.
