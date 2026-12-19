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
- Commits na branch `master` que alterem `api/**` publicam a API pelo workflow automático; alterações em `admin/**` publicam o painel. Todo push em `master` também roda `github-pages.yml` (site estático, não é deploy da API).
- Preservar os arquivos `.env` e os uploads persistentes do servidor durante deploys da API.
- Não versionar o que não é do produto: `assets/falas_leituras/` e `fastlane-mcp/` ficam fora dos commits.
- **O repositório é público**: nunca versione senhas, chaves, tokens nem dados de infraestrutura (IPs, usuários, caminhos do servidor). Eles ficam em arquivos ignorados pelo git (`credentials.json`, `android/gradle.properties`, `agents.local.md`) e nunca devem aparecer em commits ou respostas.

### 4.1 Antes de publicar

- **API**: `npm run typecheck` e `npm run build` em `api/` (é o que o CI roda; o CI **não roda os testes**). Rode os testes localmente em um banco temporário (`CREATE DATABASE`, `node ace migration:run`, `node ace test functional` com `DB_HOST=127.0.0.1 DB_NAME=<temporário>`, usando Node 22 via `npx --offline --package=node@22`) e apague o banco no fim.
- **Compatibilidade com o app já publicado**: o app antigo continua em uso depois do deploy. Mudanças de resposta devem ser aditivas; antes de subir, audite o que o app antigo (código no `git`) lê. Exemplos já tratados: pontuação fracionária só vai a quem envia `X-Decimal-Points: 1`, e `GET /notes` não lista notas livres.
- **Migrações** rodam no servidor antes do `pm2 reload` (`set -e`: se uma falhar, a API não recarrega, mas o DDL do MySQL não é transacional e o banco pode ficar parcial). Teste num banco novo e numa cópia dos dados.

### 4.2 Deploy da API

1. Commit e `git push origin master`. O workflow `deploy-api.yml` faz `npm ci`, typecheck, build, envia o código por rsync e executa `sudo /usr/local/sbin/deploy-read-bible-api` (`ops/deploy-read-bible-api`: rsync, `npm install`, `migration:run --force`, `pm2 reload read-bible-api`).
2. Acompanhar: `gh run list --workflow "Deploy API"` e `gh run watch <id> --exit-status`.
3. Verificar em produção: rotas novas respondem **401** (não 404) em `https://bibliafoco.com.br/api/<rota>`; e o WebSocket `wss://bibliafoco.com.br/api/community/ws`, ao receber `{"token":"x"}`, deve ser encerrado com o código **1008**.

### 4.3 Servidor

- O repositório é **público** e o GitHub Pages serve a raiz da branch (inclusive este arquivo). Por isso host, usuários, caminhos e portas do servidor ficam em `agents.local.md`, **não versionado**. Leia esse arquivo antes de acessar o servidor ou mexer no Apache; se ele não existir, peça os dados ao usuário.
- A política de privacidade e o `app-ads.txt` do app são servidos em `https://bibliafoco.com.br/privacy-policy.html` e `https://bibliafoco.com.br/app-ads.txt` (cópias dos arquivos da raiz do repositório). Ao alterá-los, atualize também o servidor (veja `agents.local.md`). O endereço antigo no GitHub Pages deve ser abandonado quando o repositório virar privado.
- Confirme a identidade do servidor SSH pela chave registrada em `gh variable get DEPLOY_KNOWN_HOSTS` (grave num known_hosts temporário e use `StrictHostKeyChecking=yes`); nunca aceite uma chave nova às cegas. O usuário usado pelo CI só pode rodar o script de deploy.
- O Apache atende vários sites. Para alterá-lo: registre o status de todos os sites antes, faça backup `<arquivo>.bak-<data>`, rode `apache2ctl configtest`, recarregue com `systemctl reload apache2` (nunca `restart`), compare os status depois e restaure o backup se algo mudar.
- O proxy precisa repassar `/api/community/ws` como WebSocket (`ws://`) **antes** da regra geral de `/api/`, porque o Apache usa a primeira regra que combina. Sem isso o tempo real não funciona (o handshake responde 404). O `Timeout` do Apache é maior que o intervalo de ping da API (25 s), então conexões ociosas não caem.

### 4.4 App na Play Store (`com.readbible.app`)

1. Suba a `version` do `app.json` e escreva as notas em `constants/releaseNotes.ts` sob a nova versão. O aviso "O que há de novo" aparece uma vez por versão, então **nunca reutilize uma versão já publicada**. Confira o que está publicado com o MCP `google-play-developer` (`edits_insert`, `tracks_list`; apague a edição com `edits_delete`, sem commit).
2. Gere o build com `npx eas build -p android --profile beta --non-interactive --no-wait` e acompanhe com `npx eas build:view <id> --json` (leva de 15 a 20 minutos).
3. Envie com `npx eas submit -p android --profile production --id <id> --non-interactive` e confirme com `tracks_get` na faixa `production`.

- **Use o perfil `beta` para qualquer build que vá à Play.** Ele assina com as credenciais locais (`credentials.json` + `upload-keystore.jks`, ignorados pelo git), cuja chave tem SHA1 `45:0E:A7:EC:64:97:F2:50:94:2F:73:DC:D6:5B:4B:37:3D:05:80:81`, a que a Play espera. O perfil `production` assina com a chave remota do EAS (SHA1 `71:FC:69:…`) e a Play recusa o envio ("signed with the wrong key"). O `--profile production` do `submit` só define a faixa e a chave de serviço.
- O `versionCode` é remoto (`appVersionSource: remote`) e sobe sozinho a cada build, inclusive nos que são recusados; ignore o `versionCode` do `app.json`.
- O envio publica com `releaseStatus: completed`, ou seja, 100% dos usuários depois da revisão do Google. Não há liberação gradual configurada.
- A senha da chave de upload existe só em `credentials.json` e `android/gradle.properties`. Nunca a coloque em arquivos versionados, commits ou respostas. Para trocá-la, veja `ANDROID_SIGNING_FIX.md`.
- O `.easignore` já deixa de fora o que não vai no build (`/api`, `/admin`, `fastlane-mcp/`, `assets/falas_leituras`, `.env*`).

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

- **Regras de pontos (API, `tamagoshi_points_service.ts`)**: leitura 6 por dia, questionário 2 por dia, convite confirmado 10, criação de plano 10. Na Comunidade: 1 por curtida e 1,5 por comentário de **outro** leitor em uma nota sua (curtir e comentar a própria nota não pontua) e 3 por compartilhar uma nota (própria ou não), uma vez por nota e no máximo 3 notas por dia (`NOTE_SHARE_DAILY_LIMIT`). Os pontos só valem quando confirmados pelo servidor.
- **Pontuação fracionária**: o total pode ter meio ponto. A API só devolve o valor exato a quem envia `X-Decimal-Points: 1` (`TamagoshiService`); versões antigas do app rejeitam números não inteiros ("Pontuação inválida") e recebem o valor arredondado para baixo. Mantenha essa compatibilidade em qualquer resposta nova com pontos.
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

## 7. Comunidade de notas

- **Notas** (`notes`): públicas por padrão; o autor pode torná-las privadas (em "Minhas notas" há um interruptor). Uma nota **livre** não tem versículo (`book_id` nulo e `verse_numbers = []`) e só aparece na Comunidade e em `/notes/:id`; `GET /notes` não a lista, por causa das telas de versículos (inclusive de versões antigas do app).
- **Feed** (`GET /community/notes`): 20 por página, ordenado por curtidas ou por data. Filtros `kind` (`all`, `verse`, `free`) e `bookId`; `scope=mine` traz todas as notas do usuário, inclusive privadas. O app carrega a próxima página sozinho perto do fim da lista.
- **Interações**: curtir, comentar (até 1.000 caracteres), denunciar e compartilhar. O compartilhamento gera uma imagem com a mesma estrutura da nota (referência, versículo e texto formatado) e a mensagem com os links das lojas (`utils/noteShare.ts`); `POST /community/notes/:id/share` concede os pontos.
- **Moderação** (`note_moderation_service.ts`): com 2 denúncias de contas diferentes na mesma versão do texto, o DeepSeek avalia apenas os motivos denunciados e a nota sai do feed (`community_hidden`) só se ele citar um trecho literal que prove a violação. A nota continua visível ao autor.
- **Tempo real**: o WebSocket `/community/ws` avisa (`community-change`) sobre pontos e notificações; o app se reconecta sozinho. Atualizar qualquer contagem deve notificar o autor por `notifyCommunityChange`.
- **Fotos de perfil** ficam no banco (`user_profile_pictures`), uma por usuário, e são servidas em `/uploads/profile-pictures/<nome>`. Só JPEG, PNG e WebP (conferidos pelo conteúdo) de até 5 MB; arquivos antigos em `public/uploads` continuam sendo servidos como reserva. No app, envie a foto como `File` do `expo-file-system`: o `fetch` do Expo não aceita `{ uri, type, name }` em `FormData`.
