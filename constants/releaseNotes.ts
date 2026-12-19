type ReleaseNote = {
  title: string;
  description: string;
};

// Adicione as notas sob a versão do app.json para exibir um novo aviso.
export const releaseNotes: Readonly<Partial<Record<string, readonly ReleaseNote[]>>> = {
  '1.1.5': [
    {
      title: 'Comunidade de notas',
      description: 'Suas notas agora são públicas por padrão e aparecem na Comunidade, no botão abaixo de Seu Plano. Você pode deixar qualquer nota privada quando quiser; as que você já tinha mantêm a visibilidade de antes. Curta, comente e acompanhe tudo pelo sininho.',
    },
    {
      title: 'Notas livres e Minhas notas',
      description: 'Na Comunidade, toque em + para escrever uma nota sem versículo. Filtre por livro, com ou sem versículo, e use Minhas notas para tornar cada nota pública ou privada com um toque.',
    },
    {
      title: 'Anote do seu jeito',
      description: 'Escreva em negrito, itálico ou sublinhado e escolha a fonte da nota. Na Leitura do Dia também dá para anotar: toque no número do versículo ou segure o texto.',
    },
    {
      title: 'Pontos no Tamagoshi pelas notas',
      description: 'Cada curtida de outro leitor em sua nota vale 1 ponto e cada comentário vale 1,5, com a pontuação atualizada na hora. Ao compartilhar uma nota, você ganha 3 pontos (uma vez por nota, até 3 notas por dia).',
    },
    {
      title: 'Compartilhar e denunciar',
      description: 'Compartilhe suas notas e as da Comunidade como imagem, com o versículo e o texto formatado, junto com o link para baixar o app. Se encontrar algo inadequado, use a bandeira para denunciar.',
    },
  ],
  '1.1.4': [
    {
      title: 'Leitura do Dia sem tela em branco',
      description: 'O app seleciona uma Bíblia completa com texto. Se precisar trocar ou baixar uma versão, a tela mostra um atalho.',
    },
  ],
  '1.1.3': [
    {
      title: 'Cadastro simplificado',
      description: 'Crie uma conta com uma senha de pelo menos 6 caracteres e entre sem precisar confirmar seu e-mail por código.',
    },
    {
      title: 'Entrar com o Google',
      description: 'Escolha Continuar com Google no Android. Se já tiver uma conta com o mesmo e-mail, use sua senha atual uma vez para vinculá-la.',
    },
  ],
  '1.1.2': [
    {
      title: 'Tamagoshi e ranking mensal',
      description: 'Escolha seu companheiro entre 50 opções. Ganhe pontos ao criar um plano, ler, responder ao quiz e ter convites confirmados. No ranking mensal, veja o pódio dos cinco primeiros e encontre seu Tamagoshi em destaque.',
    },
    {
      title: 'Novos sons e animações',
      description: 'Ao ganhar pontos, veja a animação e ouça um som. Ao marcar uma leitura sem ganhar pontos, você ouve um toque suave. Os sons vêm ativados e podem ser desligados em Configurações > Efeitos sonoros.',
    },
    {
      title: 'Conquistas e certificados',
      description: 'Acompanhe suas conquistas de leitura e salve ou compartilhe o certificado ao concluir um plano.',
    },
    {
      title: 'Planos de leitura mais claros',
      description: 'Retome pelo primeiro dia não lido e conclua as leituras em ordem. O cartão mostra o status e quantos dias estão em atraso. Se faltarem menos de 90 dias para o fim do ano, o novo plano anual vai até dezembro do ano seguinte. A tela do plano ficou sem anúncio.',
    },
    {
      title: 'Navegação e destaques na Bíblia',
      description: 'Escolha livro, capítulo e versículo no mesmo seletor. A lista de traduções indica os recursos de cada versão, a troca de capítulo volta ao início e agora é possível remover um destaque pela paleta de cores.',
    },
    {
      title: 'Narração e guias de voz',
      description: 'Ative “Acompanhar versículo pelo áudio” no leitor para seguir a narração. Os guias de voz opcionais trazem saudações no plano e mensagens de incentivo. O player da Harpa também foi atualizado.',
    },
    {
      title: 'Configurações, avisos e quiz',
      description: 'As configurações e a escolha do tema foram simplificadas. Avisos e confirmações seguem o tema do app, e as respostas do quiz agora são verificadas pelo servidor.',
    },
  ],
};
