type ReleaseNote = {
  title: string;
  description: string;
};

// Adicione as notas sob a versão do app.json para exibir um novo aviso.
export const releaseNotes: Readonly<Partial<Record<string, readonly ReleaseNote[]>>> = {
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
