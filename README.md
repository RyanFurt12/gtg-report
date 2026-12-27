# GTG Symple Report

Versão web, sem dependencia de IA e sem Playwright, da geração de relatório de validação de implementação GTG. A pessoa preenche cliente, cor, logo e URLs,
o servidor roda os checks e a página mostra o relatório no modelo padrão Ryan <> Monks, pronto para exportar em PDF.

## Estrutura

```
vercel.json      # build, pasta publicada, região e limite da função
package.json     # npm run dev / npm run build (sem dependências)
api/check.mjs    # função POST /api/check: valida a URL e roda os checks de um endpoint
checks.mjs       # os checks de GTG e sGTM
build.mjs        # monta dist/: public/ + template/ + logos/index.json
dev.mjs          # local: serve dist/ e passa /api/check para a mesma função de api/check.mjs
template/        # report.html (o relatório: A4 paisagem, 2 páginas) e monks-logo.svg
public/          # index.html, app.js, ui.js, favicon.svg, logos/<cliente>/
dist/            # saída do build (fora do git)
```

Node 20.11+ (usa `import.meta.dirname`). Nenhuma dependência.

## Rodar e publicar

- **Local**: `npm run dev` nesta pasta → http://localhost:4870 (`PORT=...` para trocar). Faz o papel da Vercel com a mesma
  função de `api/check.mjs`, sem login nem CLI. Refaz o build a cada carregamento da página: mudou algo em `public/` ou
  cadastrou cliente, é só dar F5. Mudou `api/check.mjs` ou `checks.mjs`? Aí reinicia (a função é carregada uma vez).
  Sem o limite de 300 s da Vercel.
- **Build** sozinho: `npm run build`.
- **Deploy**: projeto da Vercel ligado a este repositório, Root Directory na raiz dele, Framework "Other"; o resto vem do
  `vercel.json`.
- Função na região `gru1` (São Paulo), com `maxDuration` de 300 s: cada endpoint é uma chamada, e no pior caso
  (6 checks no teto de 30 s) leva ~3 min.
- A API também atende o app do blog, em outro domínio: `ORIGINS`, em `api/check.mjs`, lista quem pode chamar pelo navegador (CORS).
- Quem tem o link vê a lista de clientes cadastrados e usa o `/api/check`. Para fechar, *Deployment Protection* da Vercel.

## Como funciona

- **Sem memória.** Nada é salvo: recarregar a página apaga tudo (com relatório na tela, o navegador pede confirmação antes).
  O PDF sai pelo diálogo de impressão do navegador (Salvar como PDF, margens Nenhuma, gráficos de plano de fundo ligado).
- **Checks no servidor** (`checks.mjs`, chamado pela função), com 3 tentativas antes de dar falha. Rodam no servidor porque
  o navegador não lê `/healthy` de outro domínio (CORS). O template depende dos nomes dos checks: mudou um, mude nos dois.
- **Template** (`template/report.html`): o relatório em si. A página busca o arquivo, preenche os placeholders com o
  formulário e o resultado dos checks e mostra num iframe. Layout, textos fixos e a lógica de encaixe (matriz e metodologia
  compactam quando não cabem; títulos dos cards diminuem até caber) ficam nele.
- **Check `cache`**: falha se a CDN guarda cópia das respostas do caminho ou se o cache do navegador
  passa dos 900 s que o Google define. O sinal encontrado (ex.: `cf-cache-status: HIT`) aparece na tela, não no relatório.
  No Akamai, sem o header de debug liberado, o check passa sem prova.
- **Select e arquivo** (`public/ui.js`): desenhados no estilo do sistema por cima dos nativos, que ficam escondidos e
  continuam sendo a fonte do valor. O `app.js` lê e escreve no `<select>`/`<input type=file>` como sempre; selects criados
  depois (tipo do endpoint) ganham o visual sozinhos.
- **Textos automáticos**: veredito, resumo e próximos passos saem do resultado e ficam editáveis antes de exportar.
  `[palavra]` vira o círculo à mão; `**texto**` vira negrito.

## Logos e cores cadastrados

No topo do passo 1, "Logo e cor cadastrados" preenche o nome, a cor, o texto sobre a cor e os dois logos (endpoints são
sempre manuais). Tudo continua editável, e subir um arquivo por cima troca só aquele logo. Voltar para "Nenhum" não apaga
o nome. Cada cliente é uma pasta em `public/logos/<cliente>/`:

```
public/logos/<cliente>/
  cliente.json     {"nome": "<cliente>", "cor": "#004D8E", "corSobre": "#ffffff",
                    "logoClaro": "logo.svg", "logoSobreCor": "logo.svg", "fonte": "..."}
  logo.svg
```

- `logoClaro`: logo para o fundo claro `#eae8e4` (topo das páginas). `logoSobreCor`: para o painel na `cor` (pode ser o mesmo).
- Tamanho no relatório: o `app.js` ajusta a altura pela proporção do logo (logo largo fica mais baixo, quadrado fica maior) e
  limita a largura a 34 mm no topo (o logo Monks tem 27 mm) e 44 mm no painel. Não precisa recortar o SVG para "caber".
- `corSobre`: `#ffffff` ou `#191715` (cor clara, como o amarelo da Smart Fit). Outro valor vira "Automático".
- Cliente novo = pasta nova. A lista (`logos/index.json`) é gerada pelo `build.mjs`: no local aparece com F5, na Vercel no próximo deploy.
- A origem e a data de cada cor e logo estão no campo `fonte` do `cliente.json` (o da Hope é um SVG enviado pelo usuário,
  recolorido). Regra: só cor observada no site (logo, header ou botão), nada inventado. Logos brancos ganharam uma versão escura
  para o fundo claro (`logo.svg`) e o original foi para o painel (`logo-sobre-cor.svg`).
- Logo que só existe em PNG: vetorizar com o `potrace` (`brew install potrace`; entrada PGM com a forma em preto, uma
  passada por cor e as camadas empilhadas) quando a imagem tem resolução boa. Abaixo de ~100 px de altura o contorno sai
  ondulado: aí fica o PNG embutido no SVG (Oceanic, Simplic, Esplanada, Votorantim).

## Limites

- Requisição direta, sem navegador. Site com bot protection que barra requisição fora do navegador (ex.: Magalu, 403) dá
  falha falsa, e o IP de datacenter da Vercel é barrado mais que um de casa (medido em 04/12/2026: Magalu e Natura dão 403
  em tudo pela Vercel e passam da máquina local). Um 403/429 continua sendo falha no relatório, mas o check leva o motivo
  ("o site barrou a requisição"), o `health` barrado não insiste nos outros checks, e o veredito, o resumo e os próximos
  passos avisam que provavelmente é proteção contra bots e pedem a validação pelo navegador. Os cards do bloco de impacto
  continuam com o texto padrão de risco: revisar antes de mandar ao cliente.
- Sem o bloco `extra` (validação complementar) e sem `skip`: só o que os checks medem, mais o status Pendente.
- Cada check tem teto de 30 s (as 3 tentativas dentro dele). Se o `health` falha por rede
  (DNS, TLS, timeout, conexão recusada), os outros checks do endpoint saem como falha sem tentar: um endpoint fora do ar leva
  30 s. Respostas são lidas até 8 MB.
- Até **22 endpoints** por relatório, ou **18** se houver sGTM: com mais, os botões de adicionar travam (e trocar uma linha
  para sGTM acima de 18 volta para GTG). Margem sobre o que cabe na página 1 com falhas na matriz, medido em 04/12/2026: o
  conteúdo pode descer até 1,5 mm acima do "Feito por"; cabem 24 só de GTG (a 1,7 mm dele) e 19 com sGTM (GTG + sGTM
  viram duas tabelas; com 20, passa ~3 mm). Domínios muito longos (~48 caracteres) ainda podem não caber: aí a tela avisa para dividir em dois relatórios.
- Domínio que não cabe na coluna quebra só depois do subdomínio (`sacola-app.` / `magazineluiza.com.br`), nunca no meio
  da palavra.
- Rodar de novo mantém os textos editados à mão (com aviso); "Refazer textos automáticos" volta ao gerado.
- Só `https://` de domínio público (a função recusa IP interno, porque faz requisições em nome de quem usa a página). Sem
  protocolo, supõe `https://` (`www.site.com.br/abc123` vale); `http://` escrito é recusado.
