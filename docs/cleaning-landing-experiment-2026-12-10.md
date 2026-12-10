# Teste de landings de limpeza

## Fonte e âmbito

Duas variantes implementadas no portal, segundo os mockups escolhidos pelo proprietário. A oferta e o backend são os mesmos da página atual.

| Variante | Página | Peso inicial | Hipótese |
| --- | --- | --- | --- |
| A | /servicos-limpeza/ | 34% | Página atual, com medição do teste acrescentada |
| B | /servicos-limpeza/plataforma/ | 33% | Identidade de plataforma, marca e serviços |
| C | /servicos-limpeza/mais-tempo/ | 33% | Benefício pessoal e escolha visual da limpeza |

Ligação comum: https://guiadoproprietario.pt/go/limpeza

## Receção e integrações

- Formulário partilhado `CleaningQuoteForm.astro`, sem duplicar a validação, os consentimentos ou o contrato da API. As entradas rápidas das novas páginas passam serviço e código postal ao formulário completo. Mantêm a seleção de várias modalidades, disponibilidade, preferências de contacto e confirmação final do telemóvel e do pedido.
- `POST /api/subscribe` aceita o pedido e usa o backend de parceiros existente. Origens guardadas: `landing-servicos-limpeza`, `landing-limpeza-plataforma` e `landing-limpeza-mais-tempo`. UTMs preservadas separadamente.
- A transação existente do backend de parceiros mantém a fila durável de sincronização Sender. Reutiliza o grupo de pedidos de limpeza `bWv1LJ`. Marketing `egK8WG` continua dependente de autorização própria. Não foram criados novos grupos, automações, campanhas ou mensagens de teste.
- A origem segue no contacto novo no Sender. Para contactos já existentes, a política de sincronização existente pode preservar os campos anteriores; a atribuição do teste permanece no tracker e a origem do pedido no backend de parceiros.
- Medição de visitas, cliques, início de formulário e leads aceites com a autorização de medições existente. A atribuição é assinada, dura sete dias e conserva UTMs e identificadores de clique. A lead só conta após aceitação pelo backend, deduplicada por contacto no teste. Uma falha temporária do processamento Sender não elimina a lead aceite nem a sua conversão.
- Novas páginas com `noindex,follow`, excluídas do sitemap. Imagens ilustrativas WebP geradas para cada conceito, fonte local Manrope e licença OFL. Logótipos SVG e símbolo de favicon incluídos.

## Dashboard e publicação

A migration `0002_cleaning_landing_test.sql` cria o teste `limpeza` ativo, com distribuição 34/33/33. Não altera o piloto de energia nem substitui uma configuração de limpeza que já exista. Alterações posteriores podem ser feitas em Testes de landings, com histórico por período.

Enviar primeiro a fonte final do portal. Depois enviar o dashboard com migration, inventário, documentação e contexto no mesmo ciclo. O fluxo normal do portal compila e publica as páginas e Functions. O fluxo do dashboard aplica a migration ao tracker antes de publicar o painel privado. Não houve alteração de URLs ou orçamentos nos anúncios existentes.

Estado deste registo: implementado e validado localmente; enviado para o fluxo normal de publicação quando integrado em main. Aplicação remota da migration e publicação não observadas posteriormente. A confirmação visual e funcional online cabe ao proprietário, conforme as regras do projeto.

## Validação

- 90 testes direcionados do portal aprovados, incluindo os três caminhos reais de captação, atribuição assinada, deduplicação, falha Sender, recusa do backend, confirmação e consentimentos.
- Verificação Astro limitada às páginas/componentes afetados: 9 ficheiros, sem erros, avisos ou sugestões.
- Compilação isolada das Pages Functions aprovada. Não foi feito um build integral local.
- Revisão no browser local: escolha do serviço e código postal preservados nas duas variantes, navegação até à confirmação final, envio bloqueado até confirmação explícita, imagens carregadas, sem deslocação horizontal nas larguras verificadas de 320, 390 e 1440 px.
- Testes da migration e do histórico do dashboard aprovados. Não foram criadas leads nem enviados emails reais de teste.

## Utilização

Usar a ligação comum nos anúncios que se pretende incluir na experiência, conservando as UTMs. Abrir diretamente uma das três páginas permite rever o conteúdo, mas não gera uma atribuição do teste.

Comparar as variantes no mesmo período. O painel distingue visitas com autorização, cliques, formulários iniciados e leads aceites. Qualidade comercial e custo por lead exigem cruzamento com os resultados e custos de aquisição, não são inferidos a partir do número de formulários.
