import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
const tabler = JSON.parse(readFileSync('node_modules/@tabler/icons/icons.json'));
const devicon = JSON.parse(readFileSync('node_modules/devicon/devicon.json'));
const catalog = [];
for (const [name, item] of Object.entries(tabler)) {
  const source = `node_modules/@tabler/icons/icons/outline/${name}.svg`;
  if (!existsSync(source)) continue;
  mkdirSync('public/icons/tabler', {recursive:true});
  copyFileSync(source, `public/icons/tabler/${name}.svg`);
  catalog.push({id:`tabler:${name}`, name:name.replaceAll('-', ' '), category:item.category, aliases:item.tags ?? []});
}
for (const item of devicon) {
  const variants = item.versions.svg.filter(v => !v.includes('wordmark'));
  const variant = ['original','plain','line'].find(v => variants.includes(v)) ?? variants[0];
  if (!variant) continue;
  const source = `node_modules/devicon/icons/${item.name}/${item.name}-${variant}.svg`;
  if (!existsSync(source)) continue;
  mkdirSync('public/icons/devicon', {recursive:true});
  copyFileSync(source, `public/icons/devicon/${item.name}.svg`);
  catalog.push({id:`devicon:${item.name}`, name:item.name, category:'Technology', aliases:[...(item.altnames ?? []), ...item.tags]});
}
writeFileSync('public/icons/catalog.json',JSON.stringify(catalog));
writeFileSync('lib/icons/supported.json',JSON.stringify(catalog.map(i=>i.id)));
copyFileSync('node_modules/@tabler/icons/LICENSE','public/icons/LICENSE-tabler.txt');
copyFileSync('node_modules/devicon/LICENSE','public/icons/LICENSE-devicon.txt');
writeFileSync('public/icons/README.txt','Pinned assets: @tabler/icons 3.49.0 (Outline); Devicon 2.17.0. Rebuild with node scripts/build-icons.mjs. Original SVG variants, no wordmarks. Technology trademarks belong to their owners.\n');
console.log(`${catalog.length} pinned icons`);

await import('./build-icon-rendering.mjs');
