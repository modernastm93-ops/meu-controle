# Agente de IA para notas fiscais — Meu Controle

Este Worker executa a leitura visual das notas fiscais com Cloudflare Workers AI. Ele é independente do GitHub Pages do aplicativo.

## Modelo e franquia
- Modelo: `@cf/meta/llama-4-scout-17b-16e-instruct`.
- O modelo recebe texto e imagem e está identificado pela Cloudflare como multimodal e Zero Data Retention.
- O Workers AI Free informa uma franquia de 10.000 neurônios por dia. A quantidade de notas varia com a resolução da imagem e o tamanho da resposta. Ao exceder a franquia gratuita, inferências deixam de funcionar até o próximo reset.
- Não habilite um plano pago para este teste.

## Publicar o Worker

Pré-requisitos: conta Cloudflare gratuita, Node.js instalado e este repositório baixado no computador.

1. Abra o terminal na pasta `cloudflare/receipt-ai`.
2. Autorize o Wrangler na sua conta:

```powershell
npx wrangler login
```

3. Publique o Worker:

```powershell
npx wrangler deploy
```

O arquivo `wrangler.toml` já configura o binding `AI` exigido pelo Worker. A primeira publicação pode solicitar autorização para criar o Worker e habilitar o uso de Workers AI.

Ao concluir, o Wrangler mostrará um endereço parecido com:

```text
https://meu-controle-receipt-ai.SEU-SUBDOMINIO.workers.dev
```

Copie o endereço completo, sem `/analyze`.

## Configurar no Meu Controle

1. Abra o Meu Controle e entre em **Compras e preços**.
2. Abra **Configurar agente de IA (Cloudflare)**.
3. Cole o endereço `workers.dev` exibido pelo Wrangler.
4. Toque em **Salvar endereço da IA**.
5. Fotografe uma nota para testar.

O endereço fica salvo apenas no navegador/dispositivo em que foi configurado. Para usar a IA em outro aparelho, será necessário informar o mesmo endereço naquele aparelho também.

## Como funciona
- O navegador reduz a fotografia para JPEG e a envia ao Worker.
- O Worker chama o modelo visual, pede JSON estruturado e normaliza campos.
- A resposta retorna ao formulário de conferência. A compra não é salva até o usuário confirmar.
- O total da nota vira uma única despesa; os itens alimentam o histórico de preços.
- O Worker não persiste fotografias ou resultados em banco de dados.

## Segurança e limites
- O Worker aceita requisições do domínio `https://modernastm93-ops.github.io`, limita a imagem a 5 MB e aplica limitação básica de 8 requisições por minuto por IP/instância.
- A validação de Origin/CORS e o limitador em memória são barreiras básicas, não autenticação forte. Como o app usa login local, não existe uma sessão de servidor compartilhada para autenticar cada chamada. Use somente para teste pessoal e monitore o consumo no painel Cloudflare.
- No plano Free, mantenha a conta no plano gratuito. A Cloudflare informa que, ao ultrapassar a franquia diária do Workers AI Free, novas inferências falham em vez de continuar cobrando acima da cota.
- O modelo pode errar. Sempre confira nome, quantidade, unidade, preço unitário e total antes de salvar.
- O modelo listado pela Cloudflare tem a característica Zero Data Retention; isso não substitui a conferência da política e dos termos da plataforma antes de enviar dados fiscais sensíveis.
