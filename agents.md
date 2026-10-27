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

### 5.1 Status do cartão "Leitura de Hoje" (`getReadingStatus`)

Precedência, nesta ordem:

1. **Atrasado · N dia(s)**: o plano tem dias vencidos não lidos (ícone `alert-circle`, laranja `#C2410C`).
2. **Concluída**: a leitura mostrada já foi feita (ícone `checkmark-circle`, verde `#43A047`).
3. **Pendente**: a leitura ainda não foi feita e o plano não está atrasado (ícone `time-outline`, cinza `#55616A`).

- **O cartão nunca mostra "Em dia".** Plano criado hoje, ou leitura de hoje ainda não lida, é **Pendente**. Não é erro nem atraso, mas também não é "Em dia", porque nada foi lido.
- Esse erro já aconteceu: o `1f17288` corrigiu para "Pendente" e uma alteração posterior reintroduziu "Em dia". Qualquer mudança nesse cartão deve manter o teste "plano criado hoje, leitura não feita: pendente" passando.

### 5.2 Dias vencidos e atraso (`getReadingPlanLateDays`)

- Compara **datas de calendário** (sem horário e sem deslocamento UTC), usando só a parte de data de `startDate`.
- `dueDays = min(totalDays, max(0, hoje − startDate))` em dias corridos. O dia N vence quando `N <= dueDays`.
- A leitura do dia de criação (dia 1) **só vence na virada para o dia seguinte**: no dia da criação não há atraso, e no dia seguinte, sem leitura, há 1 dia de atraso.
- `lateDays = min(dueDays, max(0, dueDays − completedDays + diasAdiantadosConcluídos, diasVencidosPendentes))`.
- Leituras adiantadas **não cancelam** lacunas antigas (ex.: dias 4 e 5 pendentes continuam atrasados mesmo com 6 e 7 lidos).
- Plano futuro (`startDate` depois de hoje): sem dias vencidos, sem atraso.
- Plano concluído (`plan.isCompleted`): atraso 0.
- Depois da data final, o atraso fica limitado aos dias que realmente estão pendentes.

### 5.3 Qual leitura aparece em "Hoje" (`getNextPlanReading`)

- É a **leitura não concluída de menor `dayNumber`**, mesmo depois da data final do plano. Não é a leitura "da data de hoje".
- `null` significa que não há leituras pendentes.

### 5.4 Conclusão do plano

- **App (`reading-plans.tsx`)**: "Leituras concluídas" só aparece se o plano estiver concluído (`isCompleted`, ou `completedDays >= totalDays`, ou capítulos concluídos >= total) **e** todos os dias carregados estiverem concluídos.
- **API, dia concluído**: um dia só conta como concluído quando **todas** as suas leituras estão feitas (`auth_controller`, estatísticas). O total de dias vem de `reading_plans.total_days`, pois as leituras são geradas em lotes.
- **API, plano concluído** (`api/app/utils/plan_completion.ts` e `plan_schedule_completion.ts`): todas as leituras concluídas, com `completed_at`, cobrindo todos os capítulos do plano. Cada capítulo conta uma vez, porque contadores antigos e leituras sobrepostas podem contar a mais.
- **Plano ativo bloqueia a criação de outro** (`findBlockingActivePlan`), exceto se já estiver concluído. Planos concluídos são marcados `is_active = 0` e **mantidos** (leituras e histórico), pois alimentam histórico e certificados. Nunca apagar um plano concluído.

### 5.5 Não confundir com o relatório do admin

"Usuários com leitura em dia" (painel admin, `api/CALCULO_LEITURA_EM_DIA.md`) é outra regra, proporcional ao tempo decorrido do plano, e **não** define o status mostrado no app. Não misturar as duas.

### 5.6 Ao alterar essa regra

- Atualizar esta seção e `scripts/test-reading-plan-status.cjs` na mesma mudança.
- Rodar `node --test scripts/test-reading-plan-status.cjs` antes de commitar.
- Revisar o diff de `app/reading-plans.tsx` antes de commitar: não incluir alterações que o usuário não pediu e não desfazer correções anteriores (`git log -S` no texto afetado).
