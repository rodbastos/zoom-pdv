import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=')
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
    }),
)
for (const [k, v] of Object.entries(env)) process.env[k] = v

const { fetchCatalog } = await import('../lib/routes.js')
const { referenceData } = await import('../lib/sales.js')

const cat = await fetchCatalog()
console.log(`products: ${cat.products.length} | grupos: ${cat.grupos.length} | updatedAt: ${cat.updatedAt}`)
console.log('\ngrupos:', cat.grupos.map((g) => g.nome).join(', '))
console.log('\namostras:')
for (const p of cat.products.filter((x) => x.variacao_id).slice(0, 3)) console.log(' var:', JSON.stringify(p))
for (const p of cat.products.filter((x) => !x.variacao_id).slice(0, 3)) console.log(' prod:', JSON.stringify(p))
const semPreco = cat.products.filter((p) => !p.valor_venda).length
const semNome = cat.products.filter((p) => !p.nome).length
console.log(`\nsem preço: ${semPreco} | sem nome: ${semNome}`)

const refs = await referenceData()
console.log(`\nsituacoes: ${refs.situacoes.map((s) => s.nome).join(', ')}`)
console.log(`formas (${refs.formas_pagamento.length}):`, refs.formas_pagamento.slice(0, 8).map((f) => f.nome).join(', '), '…')
console.log(`lojas:`, refs.lojas.map((l) => `${l.id}:${l.nome}`).join(', '))
