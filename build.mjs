// Build: monta dist/ com a página, o template do relatório, o logo Monks e a lista de clientes (logos/index.json).
// Uso: npm run build (o npm run dev chama a cada recarga da página).
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HERE = import.meta.dirname;
const TEMPLATE = join(HERE, 'template');
export const DIST = join(HERE, 'dist');
const LOGOS = join(HERE, 'public/logos');

// Uma pasta por cliente em public/logos/<cliente>/ com cliente.json + arquivos (ver README)
async function listClients() {
  const dirs = await readdir(LOGOS, { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const d of dirs.filter((x) => x.isDirectory())) {
    try {
      const c = JSON.parse(await readFile(join(LOGOS, d.name, 'cliente.json'), 'utf8'));
      out.push({ id: d.name, nome: c.nome, cor: c.cor, corSobre: c.corSobre,
        logoClaro: c.logoClaro && `/logos/${d.name}/${c.logoClaro}`, logoSobreCor: c.logoSobreCor && `/logos/${d.name}/${c.logoSobreCor}` });
    } catch (e) {
      console.warn(`logos/${d.name}: cliente.json ausente ou inválido (${e.message})`);
    }
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export async function build() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  await cp(join(HERE, 'public'), DIST, { recursive: true });
  await cp(join(TEMPLATE, 'report.html'), join(DIST, 'template.html'));
  await cp(join(TEMPLATE, 'monks-logo.svg'), join(DIST, 'monks-logo.svg'));
  const clients = await listClients();
  await writeFile(join(DIST, 'logos/index.json'), JSON.stringify(clients));
  return clients.length;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`dist/ pronto: ${await build()} clientes cadastrados`);
