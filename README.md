# App de Contagem de Estoque — Caminhões Oficina

App web (PWA) para tablet. Abre no navegador, pode ser adicionado à tela inicial e funciona sem internet depois do primeiro acesso.

## O que já vem pronto
- 34 caminhões (LC01 a LC35 e LBTV) com os itens da aba "Base MB52" das planilhas (2.613 itens no total).
- LC15, LC18 e LC23 vieram com a base vazia nas planilhas (arquivos "ESTN"). Eles aparecem como "Base vazia" e podem ser contados adicionando os itens encontrados.
- Login com matrícula + PIN. No primeiro acesso o app pede para criar o administrador.
- Contagem às cegas: o contador vê só código, texto breve e o campo de quantidade.
- Busca por código ou nome, botões + e −, filtros "Faltam" e "Contados", barra de progresso. Salva sozinho a cada número digitado.
- Foto do caminhão/placa opcional ao iniciar.
- Cada caminhão mostra a última contagem (data, hora, quem fez e há quantos dias). Verde até 30 dias, laranja até 60, cinza depois disso.
- Exportação para Excel (aba Resumo + aba Contagem) e, para o administrador, relatório de diferenças (físico × quantidade SAP da base).
- Administração: cadastrar, bloquear e trocar PIN de usuários. Editar caminhões e adicionar caminhão novo. Backup e transferência de usuários e bases para outro tablet.

## Como colocar no ar
O app precisa ser hospedado em um endereço **https** (exigência do navegador para funcionar offline e ser instalado). Basta copiar esta pasta inteira para um servidor estático. Opções:
1. **GitHub Pages** (grátis): criar um repositório, enviar os arquivos e ativar Pages em Settings → Pages.
2. **Servidor/intranet da empresa**: pedir à TI para publicar a pasta como site estático com https.
3. **Netlify / Cloudflare Pages** (grátis): arrastar a pasta na página de deploy.

No tablet: abrir o endereço no Chrome → menu ⋮ → "Adicionar à tela inicial".

## Trocar logo e cores
Editar `config.js`: nome da empresa, arquivo do logo (colocar o `logo.png` nesta pasta) e as cores.

## Onde ficam os dados
No próprio tablet (armazenamento do navegador). Cada tablet tem seus usuários e contagens. Para juntar tudo, use Exportar Excel ou o Backup. Não limpe os dados do navegador sem antes fazer backup.

## Melhorias combinadas para depois dos testes
- Subir planilha do SAP para atualizar as bases: o código já existe e está desligado (`IMPORTAR_PLANILHA_ATIVO` no início do `app.js`).
- Sincronizar contagens de vários tablets em um lugar central.
