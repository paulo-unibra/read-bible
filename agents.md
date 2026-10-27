# Instruções para Agentes

## 1. Commit ao fim de cada demanda

Ao concluir qualquer demanda solicitada pelo usuário, sempre realizar um commit com as alterações feitas. O commit deve:

- Incluir todos os arquivos modificados relevantes para a demanda
- Ter uma mensagem clara e descritiva sobre o que foi feito
- Ser criado apenas após a demanda estar completamente concluída

## 2. Painel administrativo

- Usar Tailwind CSS para novas telas e alterações de interface no admin; não adicionar Bootstrap.
- Migrar telas antigas para Tailwind gradualmente, sem reescrever páginas fora do escopo da demanda.
- Seguir o estilo aprovado para o admin: gradientes suaves rosa/lilás, superfícies translúcidas claras, desfoque de fundo, cantos arredondados e acentos roxos.
- Manter o menu lateral no mesmo estilo visual do dashboard.
- Em listagens com paginação fixa, alinhar a barra às margens e à largura do conteúdo, reservar espaço no fim da página e evitar cobrir registros.
- Em telas de listagem que pedem filtro sticky, manter o painel preso ao topo durante a rolagem.
- Quando aplicável, permitir escolher o número de itens por página e reiniciar na primeira página ao alterar o tamanho.

## 3. Filtro de IP dos logs de auditoria

- Aceitar endereços IPv4 e IPv6 no campo de IP e validar o endereço antes de aplicar o filtro.
- Aplicar o filtro no backend por correspondência exata com o IP informado.

## 4. Publicação

- Não publicar alterações sem solicitação explícita do usuário.
- Commits na branch `master` que alterem `api/**` publicam a API pelo workflow automático; alterações em `admin/**` publicam o painel.
- Preservar os arquivos `.env` e os uploads persistentes do servidor durante deploys da API.

## 5. Plano de leitura: status, atraso e conclusão

Fonte única da regra no app: `utils/readingPlanStatus.ts` (testes em `scripts/test-reading-plan-status.cjs`). Telas, saudação (`utils/planGreeting.ts`) e mascote (`utils/readingCompanion.ts`) devem usar essas funções; nunca recalcular atraso ou status dentro de componentes.

### 5.1 Como o plano funciona

- Ao criar um plano, **todas as leituras até o fim do período são geradas de uma vez**.
- **O dia 1 é o dia da criação** (a data de início é o dia atual). Dia N = data de início + (N − 1) dias, em datas de calendário.
- O cartão "Leitura de Hoje" mostra a **leitura não concluída de menor número de dia**. Ao marcar a leitura como lida, o cartão passa para o dia seguinte.

### 5.2 Status do cartão "Leitura de Hoje" (`getReadingStatus`)

Seja `diaAtual = hoje − dataInicio + 1` (`getCurrentPlanDay`):

| Situação | Status | Visual |
| --- | --- | --- |
| Há dia anterior a hoje ainda não lido | **Atrasado · N dia(s)** | `alert-circle`, laranja `#C2410C` |
| A leitura do cartão é a de hoje (`dia <= diaAtual`) e não foi lida | **Pendente** | `time-outline`, cinza `#55616A` |
| A leitura de hoje já foi lida e o cartão mostra um dia futuro (`dia > diaAtual`) | **Em dia** | `checkmark-circle`, verde `#43A047` |
| A leitura do cartão está concluída | **Concluída** | `checkmark-circle`, verde `#43A047` |

Precedência: Atrasado, depois Concluída, depois Pendente ou Em dia.

Exemplos (plano criado em 18/10):
- 18/10, nada lido: o cartão mostra o dia 1, **Pendente**.
- 18/10, dia 1 marcado como lido: o cartão mostra o dia 2, **Em dia**.
- 19/10, dia 1 não lido: **Atrasado · 1 dia**.
- 19/10, dia 1 lido, dia 2 ainda não: o cartão mostra o dia 2, **Pendente**.
- Plano que ainda não começou (`diaAtual <= 0`): **Em dia**, nada vence.

Um plano recém-criado e sem leitura é **Pendente**, nunca "Em dia". "Em dia" só aparece depois de a leitura de hoje ser concluída. Esse erro já aconteceu duas vezes; manter os testes de "status do card" passando.

### 5.3 Dias vencidos e atraso (`getReadingPlanLateDays`)

- Compara **datas de calendário** (sem horário e sem deslocamento UTC), usando só a parte de data de `startDate`.
- `dueDays = min(totalDays, max(0, hoje − startDate))` em dias corridos. O dia N vence quando `N <= dueDays`.
- O dia de hoje nunca está atrasado: um dia **só vence na virada para o dia seguinte**. Se hoje é o dia 2 e o dia 1 está pendente, o plano está atrasado em 1 dia; com o dia 1 e o dia 2 pendentes no dia 3, são 2 dias.
- `lateDays = min(dueDays, max(0, dueDays − completedDays + diasAdiantadosConcluídos, diasVencidosPendentes))`.
- Leituras adiantadas **não cancelam** lacunas antigas (ex.: dias 4 e 5 pendentes continuam atrasados mesmo com 6 e 7 lidos).
- Plano futuro (`startDate` depois de hoje): sem dias vencidos, sem atraso.
- Plano concluído (`plan.isCompleted`): atraso 0.
- Depois da data final, o atraso fica limitado aos dias que realmente estão pendentes.

### 5.4 Qual leitura aparece em "Hoje" (`getNextPlanReading`)

- É a **leitura não concluída de menor `dayNumber`**, mesmo depois da data final do plano. Pode ser de um dia atrasado, de hoje ou de um dia futuro (quando hoje já foi lido).
- `null` significa que não há leituras pendentes.

### 5.5 Conclusão do plano

- **App (`reading-plans.tsx`)**: "Leituras concluídas" só aparece se o plano estiver concluído (`isCompleted`, ou `completedDays >= totalDays`, ou capítulos concluídos >= total) **e** todos os dias carregados estiverem concluídos.
- **API, dia concluído**: um dia só conta como concluído quando **todas** as suas leituras estão feitas (`auth_controller`, estatísticas). O total de dias vem de `reading_plans.total_days`, pois as leituras são geradas em lotes.
- **API, plano concluído** (`api/app/utils/plan_completion.ts` e `plan_schedule_completion.ts`): todas as leituras concluídas, com `completed_at`, cobrindo todos os capítulos do plano. Cada capítulo conta uma vez, porque contadores antigos e leituras sobrepostas podem contar a mais.
- **Plano ativo bloqueia a criação de outro** (`findBlockingActivePlan`), exceto se já estiver concluído. Planos concluídos são marcados `is_active = 0` e **mantidos** (leituras e histórico), pois alimentam histórico e certificados. Nunca apagar um plano concluído.

### 5.6 Não confundir com o relatório do admin

"Usuários com leitura em dia" (painel admin, `api/CALCULO_LEITURA_EM_DIA.md`) é outra regra, proporcional ao tempo decorrido do plano, e **não** define o status mostrado no app. Não misturar as duas.

### 5.7 Ao alterar essa regra

- Atualizar esta seção e `scripts/test-reading-plan-status.cjs` na mesma mudança.
- Rodar `node --test scripts/test-reading-plan-status.cjs` antes de commitar.
- Revisar o diff de `app/reading-plans.tsx` antes de commitar: não incluir alterações que o usuário não pediu e não desfazer correções anteriores (`git log -S` no texto afetado).

## 6. Pontuação do Tamagoshi: efeito sonoro e animação

Toda pontuação do Tamagoshi deve mostrar **"+N pontos"** com **efeito sonoro e animação**, em qualquer tela.

- **Regras de pontos (API, `tamagoshi_points_service.ts`)**: leitura 6 por dia, questionário 2 por dia, convite confirmado 10, criação de plano 10. Os pontos só valem quando confirmados pelo servidor.
- **Onde dispara**: um único ponto, `TamagoshiService.sync`. Ao sincronizar, `getScoreGain` (`utils/pointsReward.ts`) compara o placar mensal novo com o salvo no aparelho. Se subiu, `pointsRewardStore` (`services/PointsReward.ts`) enfileira o efeito. Não chamar o efeito direto de telas ou serviços de leitura, quiz ou convite.
- **Quando não dispara**: sem placar anterior no aparelho (primeira sincronização, não comemora pontos antigos), mudança de mês e placar igual ou menor (o servidor pode remover pontos inválidos).
- **Fila**: os efeitos aparecem um por vez, na ordem em que os pontos foram ganhos.
- **Apresentação**: `components/PointsRewardHost.tsx`, montado uma vez em `app/_layout.tsx`. Respeita "reduzir movimento" (sem faíscas nem escala) e anuncia a conquista para leitores de tela.
- **Som**: `assets/sounds/points-earned.wav`, tocado por `services/PointsSound.ts`. Segue o botão de silêncio do aparelho e **não** depende do guia de voz (`AudioGuideSettings`, que é opcional e vem desligado).
- **Nova fonte de pontos**: adicionar a regra na API, ajustar `getScoreGain` se precisar de rótulo próprio (hoje o que não é leitura nem questionário aparece como "Bônus") e cobrir em `scripts/test-points-reward.cjs`.

### 6.1 Leitura marcada sem pontuação: toque suave

- Toda leitura marcada como lida tem retorno sonoro. **Com pontos**: efeito de pontos (seção 6). **Sem pontos** (por exemplo, o dia já pontuou, ou o usuário está sem conta): toque curto `assets/sounds/reading-marked.wav`.
- Implementação: `services/ReadingMarked.ts`. Chamar `readingMarkedFeedback.begin()` antes de marcar e `finish(userId, baseline)` depois de salvar. Ele sincroniza e toca o toque só se nenhum ponto novo foi enfileirado desde o `begin`.
- Já usado em `reading-plans.tsx` ("Marcar como Lida"), `daily-reading.tsx` e `CompleteChapterButton` (leitura livre). Novas telas que marcam leitura devem usar o mesmo par `begin`/`finish`; não tocar o som direto.

### 6.2 Efeitos sonoros: padrão ligado, desligável nas configurações

- Os efeitos sonoros (som de pontos e toque de leitura marcada) vêm **habilitados por padrão** e podem ser desligados em **Configurações > Efeitos sonoros**.
- Preferência: `services/SoundEffectsSettings.ts` (AsyncStorage, chave `sound-effects:enabled`). Só o valor explícito `false` desliga; falha de leitura ou ausência de valor mantém ligado. É carregada em `app/_layout.tsx`.
- Todo efeito sonoro novo deve passar por `services/PointsSound.ts` (que consulta a preferência). Não criar players de efeito fora dele.
- Desligar remove só o **som**; a animação de "+N pontos" continua. É independente dos guias de voz (`AudioGuideSettings`), que continuam desligados por padrão.
