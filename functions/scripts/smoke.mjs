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

const only = process.argv[2]
const paths = [
  '/produtos?pagina=1',
  '/grupos_produtos',
  '/situacoes_vendas',
  '/formas_pagamentos',
  '/lojas',
  '/clientes?pagina=1',
  '/vendas?pagina=1',
]

for (const path of paths) {
  if (only && !path.startsWith(only)) continue
  const res = await fetch(`https://api.gestaoclick.com${path}`, { headers }).catch((e) => ({
    status: 0,
    text: () => Promise.resolve(e.message),
    json: () => Promise.resolve(null),
  }))
  const json = await res.json().catch(() => null)
  const data = json?.data
  console.log(`\n=== ${path} → HTTP ${res.status} code=${json?.code ?? '-'}`)
  if (Array.isArray(data)) {
    console.log(`items: ${data.length}  meta: ${JSON.stringify(json?.meta)}`)
    if (data[0]) console.log(JSON.stringify(data[0], null, 1).slice(0, 1400))
  } else {
    console.log(JSON.stringify(json)?.slice(0, 900))
  }
}
