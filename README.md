# Meu Controle — PWA v2.3

Aplicativo financeiro pessoal e familiar com tema escuro, login local, armazenamento local e suporte offline.

## Recursos
- Dashboard mensal com receitas, despesas, saldo e estimativa de quanto ainda pode gastar
- Cálculo de disponibilidade considerando despesas registradas (pagas e pendentes) e reserva mensal estimada para metas
- Cadastro, edição, busca e exclusão de lançamentos
- Categorias padrão e categorias personalizadas para despesas e receitas
- Lançamentos favoritos para registrar movimentações frequentes rapidamente
- Contas pendentes, vencimentos e marcação como pagas
- Despesas recorrentes mensais
- Orçamentos por categoria
- Metas financeiras com prazo e acompanhamento de valores guardados
- Sugestões locais com base no histórico recente
- Comparativo de despesas entre meses
- Backup JSON dos lançamentos (a exportação atual ainda não inclui metas, orçamentos, recorrências, favoritos ou categorias personalizadas)

## Executar localmente
Abra a pasta no terminal e execute `python -m http.server 8000`. Acesse `http://localhost:8000`.

## Publicação
O projeto é publicado pelo GitHub Actions no GitHub Pages:
https://modernastm93-ops.github.io/meu-controle/

## Dados, privacidade e limitações
- Lançamentos, metas, orçamentos, recorrências, compras, histórico de preços, categorias personalizadas, favoritos e credenciais locais ficam no IndexedDB deste navegador/dispositivo.
- Não há sincronização entre dispositivos. Se o agente Cloudflare for configurado, somente a foto enviada para leitura é processada pela IA remota; o aplicativo não armazena a imagem.
- A senha local é armazenada como hash PBKDF2-SHA-256; ela protege a interface, mas não criptografa o banco de dados.
- A estimativa de quanto ainda pode gastar é calculada a partir das receitas cadastradas, despesas do mês (incluindo as pendentes) e reserva mensal sugerida para as metas. Ela depende da qualidade e completude dos lançamentos.
- Sugestões são regras locais e estimativas, não consultoria financeira nem previsões.
- O backup completo v3 inclui lançamentos, recorrências, orçamentos, metas, compras, itens comprados, histórico de preços, categorias, favoritos e fechamentos. Backups completos v2 e antigos também continuam aceitos; arquivos v2 não substituem compras já registradas.

## Alertas e inteligência financeira (v1.7)
- Central local de alertas com contas vencidas e vencimentos nos próximos sete dias.
- Avisos para orçamentos acima de 85% e limites ultrapassados.
- Identificação de despesas acima das receitas e ausência de receitas cadastradas.
- Comparação com o mesmo período do mês anterior para indicar aumento relevante das despesas e categorias variáveis.
- Avisos de metas com prazo vencido.
- Prévia dos principais pontos de atenção no Dashboard e contador no menu.
- A análise roda no dispositivo ao abrir/atualizar o aplicativo; não envia notificações externas nem acessa contas bancárias.

## Fechamento mensal (v1.9)
- Relatório por competência com receitas, despesas, saldo, despesas fixas e variáveis, valores pagos e contas pendentes.
- Comparação das despesas com o mês anterior; no mês atual, compara até o mesmo dia para evitar confronto entre períodos de tamanhos diferentes.
- Ranking das categorias com maior despesa.
- Situação dos orçamentos definidos para o mês.
- Contribuições registradas para metas e contas que ainda precisam de atenção.
- Checklist de conferência antes de concluir o mês.
- Fechamentos concluídos ficam registrados no IndexedDB local. Se os lançamentos ou dados relacionados mudarem depois, o aplicativo sinaliza que o resumo está desatualizado e permite atualizá-lo ou reabri-lo.
- O fechamento não bloqueia novos registros. A impressão do relatório pode ser salva em PDF pelo navegador.

## Identidade visual v2.0
- Revisão da paleta escura com superfícies, bordas, contraste e hierarquia tipográfica unificados.
- Dashboard reorganizado em duas colunas em telas maiores e fluxo vertical em celulares.
- Refinamento do cabeçalho, menu lateral, cartões, formulários, botões, estados e espaçamentos.
- Descrições curtas nas telas internas para orientar a navegação.
- Ajustes de acessibilidade para foco de teclado e preferência por movimento reduzido.
- Relatório mensal com estilos próprios para impressão e salvamento em PDF.

## Dashboard v2.1 — layout e design
- Dashboard reconstruído com grade responsiva própria, espaçamento consistente e cartões com maior área útil.
- No celular, os cartões principais ficam em uma coluna com respiro entre blocos; os dois indicadores de gastos ficam lado a lado em telas comuns e empilhados em telas estreitas.
- Em telas maiores, resumo, disponibilidade, alertas e indicadores são organizados em duas colunas com o gráfico ocupando a largura total.
- Tipografia, hierarquia de valores, cartões e seletor de período receberam refinamento visual.

## Preparação para uso diário — v2.2
- Backup completo JSON de lançamentos, despesas recorrentes, orçamentos, metas, categorias personalizadas, favoritos e fechamentos mensais.
- Restauração validada antes de substituir dados; a importação é aplicada em uma única transação IndexedDB.
- Backups antigos da versão 1, que contêm somente lançamentos, continuam aceitos e preservam as demais informações que já existem no dispositivo.
- O login local não é exportado. A senha atual do dispositivo é preservada ao restaurar um backup.
- Os dados continuam locais neste navegador/dispositivo. Não há sincronização automática entre aparelhos; exporte e guarde backups em local seguro regularmente.


## Compras e histórico de preços (v2.3)
- Nova área "Compras e preços" no menu.
- Fotografia de nota pelo iPhone ou seleção de imagem da galeria.
- Leitura OCR em português com Tesseract.js 7.0.0 executada no navegador; a primeira leitura precisa de internet para carregar a biblioteca, o motor e o modelo de idioma.
- O OCR sugere estabelecimento, data, total e linhas de produtos. Os dados precisam ser conferidos e corrigidos antes de salvar; a identificação automática não é garantida para todos os layouts de nota.
- Ao salvar uma compra, o sistema grava a compra, os produtos e uma única despesa vinculada ao valor total da nota, em uma transação de banco.
- A pesquisa mostra o último preço identificado e o histórico por produto/unidade, com comparação entre os dois registros mais recentes.
- Compras podem ser cadastradas manualmente quando a nota não puder ser lida.
- A fotografia da nota não é armazenada pelo aplicativo. São salvos apenas os dados confirmados.
- O backup completo v3 passou a incluir compras e histórico de preços, preservando o vínculo com a despesa.
- O módulo utiliza o mesmo banco local do app. Nesta versão, os dados ainda não são sincronizados entre iPhones; cada aparelho mantém seu próprio banco.


## Reconhecimento aprimorado de notas (v2.3.2)
- Pré-processamento local da imagem: ampliação controlada, escala de cinza, ajuste de contraste e versão binarizada.
- Até três leituras OCR por fotografia, com modos de segmentação diferentes, selecionando a leitura com melhor pontuação.
- Leitura com resolução declarada de 300 DPI e preservação dos espaços entre colunas.
- Parser de itens melhorado para linhas de produtos pesáveis (quantidade em kg, preço por kg e total), remoção de códigos numéricos no início da descrição e exclusão de linhas fiscais/IBPT.
- O sistema não inventa mais o total somando apenas os itens reconhecidos: sem rótulo de total detectável, o campo exige conferência manual.
- Campos de estabelecimento, data e total que não forem identificados com confiança são sinalizados para revisão.
- A imagem original é processada no navegador e não é enviada nem guardada pelo aplicativo.


## Agente de IA para notas fiscais (preparação v2.4)
O módulo Compras pode utilizar um Worker separado da Cloudflare com Workers AI e o modelo multimodal `@cf/meta/llama-4-scout-17b-16e-instruct`.
- O Worker recebe uma fotografia compactada pelo navegador e devolve estabelecimento, data, total, forma de pagamento, produtos, quantidades, unidades, preço unitário e total por item.
- O prompt exige que o modelo não invente campos; valores não legíveis devem voltar como nulos e ser revisados.
- A aplicação continua exigindo conferência humana antes de gravar a compra e criar a despesa vinculada.
- As imagens não são salvas pelo Meu Controle. O Worker não registra o conteúdo da fotografia em logs.
- O endereço do Worker é configurado na própria tela Compras e Preços e fica armazenado apenas no dispositivo atual.
- A integração permanece inativa até o Worker ser publicado na conta Cloudflare e seu endereço ser configurado no app. Sem configuração, o leitor OCR local continua disponível.
- Guia de publicação: `cloudflare/receipt-ai/README.md`.
- A Cloudflare informa uma franquia de 10.000 neurônios por dia no Workers AI Free. O número de notas por dia varia conforme tamanho das imagens e respostas; ao esgotar a franquia gratuita, as inferências deixam de funcionar até o próximo ciclo diário.
- O Worker limita o tamanho da imagem, restringe CORS ao domínio do app e aplica uma limitação básica de requisições por IP/instância. Isso ajuda a reduzir abuso, mas não é autenticação forte; mantenha a conta Cloudflare no plano Free durante o teste.


## Agente visual de IA para notas fiscais (v2.4 - integração preparada)
- Foi adicionado um Worker separado em `cloudflare/receipt-ai`, usando Workers AI e o modelo multimodal Llama 4 Scout.
- O agente identifica estabelecimento, data, total, pagamento e produtos; sinaliza campos incertos e valida quantidade × preço unitário e soma dos itens.
- A imagem é compactada no navegador e enviada à Cloudflare apenas durante a análise; o aplicativo guarda somente os dados confirmados.
- A integração ainda precisa ser publicada na conta Cloudflare do proprietário. Até a configuração do endereço `workers.dev` em Compras e Preços, o leitor local continua sendo usado.
- Veja as instruções em `cloudflare/receipt-ai/README.md`.
- A franquia publicada pela Cloudflare para Workers AI Free é de 10.000 neurônios por dia. O número de notas varia conforme o uso; ao atingir a franquia, a IA pode parar de responder até o reset diário.
- A restrição por origem e o limitador de chamadas do Worker são proteções básicas, não substituem autenticação forte. Mantenha a conta Cloudflare no plano Free durante o teste.
