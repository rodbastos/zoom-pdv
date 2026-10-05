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

const headers = {
  'Content-Type': 'application/json',
  'access-token': env.GC_ACCESS_TOKEN ?? '',
  'secret-access-token': env.GC_SECRET_TOKEN ?? '',
}
const get = async (p) => (await fetch(`https://api.gestaoclick.com${p}`, { headers })).json()

const sit = await get('/situacoes_vendas')
console.log('=== situacoes (todos os campos dos que se chamam Concretizada):')
for (const s of sit?.data ?? []) {
  if (/concret/i.test(s.nome ?? '')) console.log(JSON.stringify(s))
}

const formas = await get('/formas_pagamentos')
console.log('\n=== formas de pagamento (pdv flag / loja / tipo / movimentacao):')
for (const w of formas?.data ?? []) {
  const f = w.FormasPagamento ?? w
  console.log(
    `${f.id} | ${f.nome} | pdv=${f.disponivel_pdv} | loja=${f.loja_id ?? '-'} | tipo=${f.tipo} | mov=${f.movimentacao} | ativo=${f.ativo ?? '-'}`,
  )
}
