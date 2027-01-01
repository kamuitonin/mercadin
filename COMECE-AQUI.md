<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mercadin-lockup-dark.svg" />
    <img src="assets/brand/mercadin-lockup-light.svg" alt="Mercadin" width="240" />
  </picture>
</p>

<h1 align="center">Mercadin — Guia Simples para Donos de Mercadinho</h1>

<p align="center">
  Você não precisa entender de programação para usar o Mercadin.<br />
  <sub>Se você é desenvolvedor(a) ou técnico(a), veja o <a href="README.md">README técnico</a>.</sub>
</p>

<p align="center">
  <strong><img src="assets/flags/br.svg" alt="BR" width="18" /> Português</strong> · <a href="GET-STARTED.md"><img src="assets/flags/ca.svg" alt="CA" width="18" /> English</a>
</p>

---

## O que o Mercadin faz no seu balcão

- **Caixa rápido:** busca produtos, lê código de barras pela câmera, vende por peso e aceita Dinheiro (com troco), Pix e Cartão na mesma venda.
- **Estoque sem travar venda:** o estoque baixa sozinho quando você vende. Se algum item estiver zerado, ele avisa discretamente, mas **nunca impede a venda**.
- **Funciona sem internet:** depois de aberto no navegador, ele continua funcionando no seu aparelho mesmo se a internet cair.
- **Gratuito e sem mensalidade:** é um programa aberto (licença Apache-2.0). Você não paga assinatura nem precisa cadastrar cartão.
- **Seus dados ficam com você:** as vendas e produtos ficam salvos no seu próprio computador ou tablet.

---

## Jeito 1 — Pedir para uma IA instalar para você (Recomendado)

Tempo médio: **5 a 10 minutos**.

1. Abra a IA que você já usa (**Antigravity**, **ChatGPT**, **Gemini**, **Claude** ou **Cursor**).
2. **Copie todo o texto** dentro da caixa abaixo.
3. **Cole na conversa**, envie e siga um passo de cada vez.

```text
Quero instalar e abrir o Mercadin no meu aparelho para usar no meu mercadinho.
O código oficial está em: https://github.com/kamuitonin/mercadin.git

Eu tenho pouco ou nenhum conhecimento técnico. Siga estas regras em TODAS as suas respostas:
1. Fale em português simples e direto, sem jargão técnico (se precisar abrir um programa ou janela, diga exatamente onde clicar).
2. Não faça introduções, elogios nem textões. Vá direto para a ação.
3. Mostre apenas 1 passo por mensagem.
4. Sempre mostre onde estamos ("Etapa X de Y") e quanto tempo vai levar (em minutos).
5. Use listas curtas (no máximo 5 itens).
6. Se você tiver acesso ao meu computador/terminal (como Antigravity, Cursor ou Claude Code), faça a instalação você mesmo: confira se Node.js >= 20 e pnpm existem, baixe o projeto, rode `pnpm install` e `pnpm dev` (no Windows PowerShell, se der erro de política de script `.ps1`, use `corepack.cmd pnpm`).
7. Se você for uma IA só de chat (como ChatGPT ou Gemini na web), me guie clique a clique.
8. Segurança obrigatória: NUNCA me peça cartão de crédito, NUNCA crie conta paga em nuvem, NUNCA apague meus arquivos e NUNCA peça minhas senhas pessoais.
9. Se acontecer algum erro, explique com calma em 1 frase e me peça apenas a primeira linha do erro ou um print.
10. Quando o Mercadin abrir no navegador, me ofereça ajuda para fazer os 3 primeiros testes: cadastrar 1 produto, abrir o caixa e fazer 1 venda teste.

Comece agora com UMA única pergunta curta:
Qual aparelho eu estou usando (Windows, Mac ou celular/tablet) — e você pode rodar os comandos por mim ou prefere me guiar clique a clique?
```

> *Dica:* esse formato direto (1 passo por vez, sem textão, com progresso e tempo estimado) foi inspirado no projeto [ayghri/i-have-adhd](https://github.com/ayghri/i-have-adhd).

---

## Jeito 2 — Mandar para alguém de confiança ou técnico

Se preferir que um sobrinho(a), amigo(a) ou técnico(a) faça a instalação, envie este link:

- [Guia técnico de instalação (`README.md`)](README.md)
- [Guias de hospedagem opcional na internet (`docs/deploy/`)](docs/deploy/README.md)

---

## Seus primeiros 5 minutos no Mercadin

Assim que o Mercadin abrir no navegador:

1. **Cadastre 1 produto teste** — vá em Produtos/Estoque, coloque um nome (ex.: "Arroz 1kg"), o preço e clique em salvar. *(~2 min)*
2. **Abra o caixa** — vá na tela de Caixa e informe quanto tem de troco inicial na gaveta. *(~1 min)*
3. **Faça 1 venda teste** — volte para o PDV, escolha o produto, simule o pagamento (Dinheiro, Pix ou Cartão) e finalize. *(~2 min)*

Pronto! Você já viu o fluxo completo do balcão funcionando.

---

## Perguntas frequentes no comércio

**Se a internet cair, perco as vendas?**
Não. O Mercadin funciona direto no seu navegador com banco local e continua salvando normalmente mesmo sem internet.

**Preciso pagar mensalidade ou cadastrar cartão?**
Não. O Mercadin é gratuito e open source. Você só teria algum custo se decidisse, por conta própria, contratar um servidor na internet no futuro.

**Onde ficam meus dados?**
Por padrão, ficam salvos apenas no computador ou tablet onde você abriu o Mercadin.

**Como não perder meus dados (backup)?**
Não limpe os dados/cache do navegador onde você usa o Mercadin. Se quiser cópia de segurança em outro lugar, peça ao seu técnico ou consulte [docs/deploy/README.md](docs/deploy/README.md).

**Posso usar no tablet ou celular?**
Sim, ele foi feito pensando em telas de computador e tablet no balcão. Para abrir em vários aparelhos ao mesmo tempo, peça ajuda para configurar o servidor opcional descrito em [docs/deploy/README.md](docs/deploy/README.md).
