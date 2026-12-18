# Zoom PDV — Aventura Horto

PWA de PDV **offline-first** integrado ao ERP **GestãoClick**, para venda de produtos da Zoom Aventura Horto.

- **Sem internet:** o app abre normalmente (PWA instalado), o catálogo vem do IndexedDB e as vendas ficam em fila local até a rede voltar.
- **Sem NF-e e sem maquininha:** registra venda + forma de pagamento no GestãoClick.
- **Impressão:** termo de consentimento em A4 via `window.print()` (qualquer impressora instalada).
- **Sem dados do cliente:** vendas usam um cliente genérico "Consumidor" resolvido automaticamente.
- **Acesso:** login com conta Google (Firebase Auth). O primeiro usuário a entrar vira **admin**; os demais ficam pendentes até um admin aprovar em Config → Usuários. Single-tenant: só a Zoom Aventura Horto.
- **Aparência:** tema claro por padrão; botão de sol/lua no cabeçalho alterna o tema escuro e salva a escolha na conta do usuário (perfil em `users/{uid}.settings`).

## Arquitetura

```
Tablet/PC (PWA — React+Vite, IndexedDB)
   └─ HTTPS → Firebase Hosting (zoom-aventura.web.app)
        └─ rewrite /api/** → Cloud Function (Node, Express)
             ├─ proxy autenticado → api.gestaoclick.com
             ├─ verifica ID token do Firebase Auth (Bearer) + papel do usuário
             ├─ Firestore: sales (auditoria + dedupe), cache (catálogo), config, users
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
```

`web/.env`: `VITE_API_URL` (vazio em produção; `https://zoom-aventura.web.app` para dev local sem emulador) e as chaves públicas do app web Firebase (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` — obtidas com `firebase apps:sdkconfig`).

### 2. Firebase Authentication

Ative o provedor **Google** em
https://console.firebase.google.com/project/zoom-aventura/authentication/providers
(`zoom-aventura.web.app` e `localhost` já são domínios autorizados por padrão).

O app exige `Authorization: Bearer <idToken>` em toda rota `/api/*`. A Function
cria automaticamente o doc `users/{uid}` no primeiro login: o **primeiro usuário
vira `admin`** e os próximos entram como `user` **inativo** até aprovação em
Config → Usuários. `admin` gerencia usuários e as configurações compartilhadas;
preferências por usuário ficam em `users/{uid}.settings` (`PUT /api/me/settings`).

### Perfis de configuração (lojas)

A Zoom tem várias lojas/pontos de venda (Horto, Bike Park…). `config/app` é o
perfil **Padrão** (global). Admins podem criar perfis nomeados em `profiles/{id}`
(Config → Lojas e perfis) com loja, situação, termo, canal de venda, seleção de
itens **e formas de pagamento aceitas** — campo vazio no perfil **herda o
Padrão**. Em Config → Usuários, o admin libera uma ou mais lojas por operador
(`users/{uid}.perfil_ids` — vazio = nenhuma; admins operam todas). Em Vender,
uma loja é automática; com várias, a escolha fica salva por conta no dispositivo.
A venda grava um snapshot do config
efetivo (`sales/{uuid}.config_snapshot`), então o reenvio agendado usa a
loja/situação do perfil que vendeu. O Padrão não é uma loja de venda.

### Edição e estorno de vendas

No Histórico, cada pedido pode ser **editado** (itens, desconto, pagamentos) ou
**estornado**. Vendas ainda locais (`pending`/`error`) mudam só no dispositivo e
seguem a fila normal. Já sincronizadas, a alteração vira `PUT /vendas/{id}` no
GestãoClick (os itens enviados substituem os anteriores) e o estorno tenta
`DELETE /vendas/{id}` com fallback para a situação "Cancelada". Se o GestãoClick
estiver fora, edição/estorno ficam `pending` e o job de retry conclui depois.
Edição e estorno de vendas já no servidor exigem **admin**. O Histórico combina
as vendas locais com as últimas 200 recebidas pelo servidor (`GET /api/sales`),
de qualquer dispositivo. Operadores veem as lojas atribuídas; admins veem todas,
inclusive vendas antigas sem perfil. **Atualizar** só consulta o histórico;
**Sincronizar agora** envia vendas pendentes, reprocessa a fila do servidor e
ainda atualiza catálogo e lojas — é o sync único do app para operadores (a
tela Config é exclusiva de admins). Publique o índice de `sales`
em `firestore.indexes.json` antes de liberar a consulta por loja.

### 3. Plano Blaze

Cloud Functions exige plano **Blaze** no projeto `zoom-aventura`:
https://console.firebase.google.com/project/zoom-aventura/usage/details
(custo efetivo ~zero nessa escala; pede cartão apenas como garantia)

### 4. Deploy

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

- **Catálogo:** `/api/catalog` busca produtos, variações e serviços com preço no GestãoClick, grava cache no Firestore e devolve ao PWA, que grava em Dexie. Em Config, selecione os itens vendidos no Horto e salve a lista no perfil desejado; sem seleção salva, o PDV sugere serviços com preço e oculta produtos físicos. Se o GestãoClick estiver fora, a Function devolve o último cache; se o dispositivo estiver sem rede, usa o Dexie.
- **Venda:** sempre gravada primeiro no IndexedDB (`status: pending`). O sync engine (evento `online` + intervalo 30s) envia para `/api/sales` com `client_uuid` — a Function deduplica por esse uuid, cria a venda no GestãoClick e registra auditoria em `sales/{uuid}`.
- **GestãoClick fora:** a Function aceita a venda como `pending` no Firestore e o job `retryPending` reenvia a cada 15 min — o dispositivo marca `server_pending` e não retenta.
- **Impressão:** 100% local, funciona offline.

## Configuração inicial no app (tela Config)

1. Entrar com a conta Google do responsável — o primeiro login vira **admin**.
2. Conferir **Situação da venda** (auto-detecta "Concretizada"; ajustável).
3. Conferir **Loja** (se não configurada, a Function usa automaticamente a loja Zoom Aventura Horto).
4. Editar o **texto do termo de consentimento** (revisão jurídica recomendada).
5. **Sincronizar** o catálogo e selecionar os serviços e produtos vendidos no Horto; **Salvar seleção** grava no perfil em edição (Padrão ou nomeado).
6. Opcional: criar **perfis de configuração** por ponto de venda (ex.: "Loja Horto", "Quiosque") e orientar cada operador a escolher o seu em **Perfil do PDV**.
7. Em **Usuários**, aprovar as contas dos demais operadores conforme entrarem pela primeira vez.

## API GestãoClick (notas)

- Base `https://api.gestaoclick.com`, headers `access-token` + `secret-access-token`.
- Listas paginam via `?pagina=N` (`meta.proxima_pagina`); itens aninhados usam wrapper (`{produto:{...}}`, `{pagamento:{...}}`, `{variacao:{...}}`, `{FormasPagamento:{...}}`).
- Busca de cliente: `GET /clientes?nome=...`.
- Venda PDV: `POST /vendas` com `tipo:"produto"` ou `tipo:"servico"`, `cliente_id`, `situacao_id`, `condicao_pagamento:"a_vista"`, `produtos`, `servicos` e `pagamentos` embutidos.
- Produtos com variação são "achatados" no catálogo local (uma linha por variação, com `variacao_id`).
- Se o POST com `pagamentos` embutidos falhar num formato inesperado, o código tenta sem eles e registra um warning na auditoria.

## Limitações conhecidas

- Vendas offline simultâneas em 2+ dispositivos podem exceder estoque (o GestãoClick valida na sincronização).
- O primeiro login exige internet; depois a sessão persiste e o PDV segue operando offline.
- Para proteção extra contra abuso da API, ative **Firebase App Check**.
- O logo do cabeçalho, o favicon e os ícones instaláveis do PWA usam `web/public/zoom.png`.
