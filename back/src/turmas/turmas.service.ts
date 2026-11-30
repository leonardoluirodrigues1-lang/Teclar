// A regra do grupo "Turmas (professor)" do CONTRATO-API.md: GET /turmas
// (ativas ou arquivadas), POST /turmas, GET /turmas/:id, PATCH /turmas/:id
// (renomear, trocar a capa, arquivar, desarquivar),
// POST /turmas/:id/codigo/novo e PUT/GET/DELETE /turmas/:id/capa (a imagem). (As rotas de atribuição, também do grupo,
// estão em src/atribuicoes/.)
//
// Vale para todas:
//   - Só conta (Users) mexe em turma: token de aluno é 403 TIPO_INVALIDO.
//   - O ProfessorID sai SEMPRE do token. Nada do corpo nem da URL diz de
//     quem é a turma.
//   - Turma de outra conta é 404 NAO_ENCONTRADO, igual à que não existe:
//     um 403 confirmaria a quem tenta ids que aquela turma existe.
//   - Não existe excluir turma, só arquivar (Ativa = false): o histórico de
//     treino dos alunos continua.
import { randomInt, randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AlunosService } from '../alunos/alunos.service.js';
import { professorDoToken, recusarProfessorIdNoCorpo } from '../autenticacao/professor-do-token.js';
import type { Identidade } from '../autenticacao/token.js';
import { BancoService } from '../banco/banco.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { diaDe } from '../sessoes/dias-seguidos.js';
import { turmaDaConta } from './turma-da-conta.js';
import { temCaractereDeControle } from '../texto-limpo.js';
import { dadosInvalidos } from '../dados-invalidos.js';
import { bytesDaCapa, capaComoDataUrl, turmasComCapa } from './capa.js';

// O corpo do POST /turmas como chega. Tudo unknown: vem da rede, e um curl
// pode mandar qualquer coisa. professorId está aqui só para ser RECUSADO
// (ver recusarProfessorIdNoCorpo).
export interface CorpoDaTurmaNova {
  nome?: unknown;
  ano?: unknown;
  semestre?: unknown;
  professorId?: unknown;
}

// O corpo do PATCH /turmas/:id. Cada campo é uma das quatro operações;
// só o que vier muda.
export interface CorpoDaAlteracao {
  nome?: unknown;
  capaSemente?: unknown;
  ativa?: unknown;
}

// A turma na forma do tipo Turma do front (js/nucleo/tipos.ts).
export interface Turma {
  id: string;
  codigo: string;
  professorId: string;
  nome: string;
  totalAlunos: number;
  totalExercicios: number;
  periodo?: string;
  /** O ano da turma (ClassesProf.Ano): a importação por CSV confere as linhas por ele. */
  ano?: number;
  capaSemente?: number;
  /** Tem imagem enviada (GET /turmas/:id/capa). false: só o desenho da semente. */
  temCapa: boolean;
  ativa: boolean;
  dataCriacao: string;
}

// GET /turmas/:id/capa.
export interface ImagemDaCapa {
  imagem: string;
}

// GET /turmas/:id: a turma mais o PPM médio do topo da tela de turma.
export interface TurmaDetalhe extends Turma {
  ppmMedio: number | null;
}

export interface CodigoDaTurma {
  codigo: string;
}

// As duas contagens de toda resposta, feitas pelo banco (COUNT), nunca
// pela tela: alunos ativos da turma e exercícios atribuídos a ela.
const COM_CONTAGENS = {
  professoresturmas: { select: { ProfessorID: true } },
  _count: { select: { alunosturmas: { where: { Ativo: true } }, atribuicoesprof: true } },
} satisfies Prisma.classesprofInclude;

type TurmaComContagens = Prisma.classesprofGetPayload<{ include: typeof COM_CONTAGENS }>;

// O código que o professor escreve na lousa e o aluno digita no login: 6
// caracteres de A-Z e 2-9, sem I, O, 0 e 1, que se confundem à mão. Só
// maiúsculas, então o "l" minúsculo nem aparece.
const ALFABETO_DO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TAMANHO_DO_CODIGO = 6;

// Com 32^6 (~1 bilhão) de códigos, repetir é raríssimo; o limite só
// impede um laço infinito se algo der muito errado no banco.
const TENTATIVAS_DE_CODIGO = 5;

// Nome da turma: 3 a 100 caracteres (ClassesProf.NomeTurma é VARCHAR(100)).
const NOME_MINIMO = 3;
const NOME_MAXIMO = 100;

// Ano e CapaSemente são INT no MySQL: um número maior que isso daria erro
// 500 no INSERT, em vez de 400.
const MAIOR_INT = 2147483647;
const MENOR_INT = -2147483648;

@Injectable()
export class TurmasService {
  constructor(
    private readonly banco: BancoService,
    private readonly alunos: AlunosService,
  ) {}

  // GET /turmas e GET /turmas?ativa=false. Só "false" pede as arquivadas;
  // sem o parâmetro (ou com outro valor) vêm as ativas, como no mock.
  async listar(identidade: Identidade, ativa: string | undefined): Promise<Turma[]> {
    const professorId = professorDoToken(identidade);
    const turmas = await this.banco.classesprof.findMany({
      where: { professoresturmas: { ProfessorID: professorId }, Ativa: ativa !== 'false' },
      include: COM_CONTAGENS,
      orderBy: { Data_Criacao: 'asc' },
    });
    const comCapa = await turmasComCapa(this.banco, turmas.map((turma) => turma.ClassID));
    return turmas.map((turma) => turmaNaForma(turma, comCapa.has(turma.ClassID)));
  }

  // POST /turmas. Nasce ativa, com código e capa sorteados pelo back.
  async criar(identidade: Identidade, corpo: CorpoDaTurmaNova): Promise<Turma> {
    const professorId = professorDoToken(identidade);
    recusarProfessorIdNoCorpo(corpo);
    // Tudo validado antes de tocar no banco.
    const nome = nomeDaTurma(corpo?.nome);
    const ano = anoDaTurma(corpo?.ano);
    const semestre = semestreDaTurma(corpo?.semestre);
    await this.exigirNomeLivre(professorId, nome);

    // Turma e vínculo com o professor na mesma transação: sem o vínculo a
    // turma ficaria sem dono. O sorteio do código fica fora, para a
    // colisão (P2002) desfazer a transação inteira e sortear outro.
    const turma = await comCodigoNovo((codigo) =>
      this.banco.$transaction(async (tx) => {
        const classId = randomUUID();
        await tx.classesprof.create({
          data: {
            ClassID: classId,
            Codigo: codigo,
            NomeTurma: nome,
            Ano: ano,
            Semestre: semestre,
            CapaSemente: sortearCapa(),
          },
        });
        await tx.professoresturmas.create({ data: { ClassID: classId, ProfessorID: professorId } });
        return tx.classesprof.findUniqueOrThrow({ where: { ClassID: classId }, include: COM_CONTAGENS });
      }),
    );
    return turmaNaForma(turma, false);
  }

  // GET /turmas/:id. Vale para turma ativa ou arquivada: o contrato só dá
  // 404 para a que não existe ou é de outra conta.
  //
  // ppmMedio é a média, com 1 casa decimal, do PPM médio de cada aluno que
  // treinou — os mesmos números da lista GET /turmas/:id/alunos, que a
  // mesma tela mostra logo abaixo (por isso a lista é reaproveitada do
  // AlunosService, e não recalculada aqui). Quem nunca concluiu sessão
  // não puxa a média para baixo: simplesmente não entra. Ninguém treinou:
  // null, nunca 0.
  async obter(identidade: Identidade, id: string): Promise<TurmaDetalhe> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, id);
    const turma = await this.banco.classesprof.findUniqueOrThrow({ where: { ClassID: id }, include: COM_CONTAGENS });
    const alunos = await this.alunos.listar(identidade, id);
    const mediasDosAlunos = alunos.map((aluno) => aluno.wpmMedio).filter((media) => media !== null);
    const comCapa = await turmasComCapa(this.banco, [id]);
    return { ...turmaNaForma(turma, comCapa.has(id)), ppmMedio: mediaComUmaCasa(mediasDosAlunos) };
  }

  // PATCH /turmas/:id. Pode vir mais de um campo; todos são validados antes
  // de gravar qualquer um, para não ficar meia alteração feita.
  async alterar(identidade: Identidade, id: string, corpo: CorpoDaAlteracao): Promise<Turma> {
    const professorId = professorDoToken(identidade);
    const atual = await turmaDaConta(this.banco, professorId, id);

    const dados: Prisma.classesprofUpdateInput = {};
    if (corpo?.nome !== undefined) {
      dados.NomeTurma = nomeDaTurma(corpo.nome);
    }
    if (corpo?.capaSemente !== undefined) {
      dados.CapaSemente = capaDaTurma(corpo.capaSemente);
    }
    if (corpo?.ativa !== undefined) {
      dados.Ativa = ativaDaTurma(corpo.ativa);
    }
    // O nome só é único entre ativas, então quem confere é a turma como vai
    // FICAR: renomear uma ativa e desarquivar podem colidir; mexer numa
    // arquivada (ou arquivar) não.
    const ficaAtiva = typeof dados.Ativa === 'boolean' ? dados.Ativa : atual.Ativa;
    const ficaComNome = typeof dados.NomeTurma === 'string' ? dados.NomeTurma : atual.NomeTurma;
    if (ficaAtiva && ficaComNome !== null) {
      await this.exigirNomeLivre(professorId, ficaComNome, id);
    }

    const turma = await this.banco.classesprof.update({
      where: { ClassID: id },
      data: dados,
      include: COM_CONTAGENS,
    });
    const comCapa = await turmasComCapa(this.banco, [id]);
    return turmaNaForma(turma, comCapa.has(id));
  }

  // PUT /turmas/:id/capa. Troca a imagem (a de antes some); a semente fica,
  // para o desenho voltar se a imagem for removida. Turma arquivada também
  // pode: o PATCH deixa trocar a semente dela.
  async gravarCapa(identidade: Identidade, id: string, corpo: { imagem?: unknown }): Promise<Turma> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, id);
    const bytes = bytesDaCapa(corpo?.imagem);
    const turma = await this.banco.classesprof.update({
      where: { ClassID: id },
      data: { CapaImagem: bytes },
      include: COM_CONTAGENS,
    });
    return turmaNaForma(turma, true);
  }

  // GET /turmas/:id/capa. Sem imagem é 404 também: a tela só pede quando
  // a Turma diz temCapa.
  async capa(identidade: Identidade, id: string): Promise<ImagemDaCapa> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, id);
    const linha = await this.banco.classesprof.findUniqueOrThrow({
      where: { ClassID: id },
      select: { CapaImagem: true },
    });
    if (!linha.CapaImagem) {
      throw semCapa();
    }
    return { imagem: capaComoDataUrl(linha.CapaImagem) };
  }

  // DELETE /turmas/:id/capa. Volta ao desenho da semente. Sem imagem não é
  // erro: o resultado pedido (turma sem imagem) já vale.
  async apagarCapa(identidade: Identidade, id: string): Promise<void> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, id);
    await this.banco.classesprof.update({ where: { ClassID: id }, data: { CapaImagem: null } });
  }

  // POST /turmas/:id/codigo/novo. O código antigo para de valer na hora,
  // porque o login procura a turma por ClassesProf.Codigo e ele não está
  // mais lá. As senhas ficam nas matrículas (alunosturmas) e nem são tocadas.
  async novoCodigo(identidade: Identidade, id: string): Promise<CodigoDaTurma> {
    const professorId = professorDoToken(identidade);
    await turmaDaConta(this.banco, professorId, id);

    const turma = await comCodigoNovo((codigo) =>
      this.banco.classesprof.update({ where: { ClassID: id }, data: { Codigo: codigo } }),
    );
    return { codigo: turma.Codigo };
  }

  // 409 se a conta já tem outra turma ATIVA com esse nome. Arquivada não
  // conta (a mesma regra de Categorias): quem arquiva "9º Ano A — Manhã" no
  // fim do ano cria a do ano seguinte com o mesmo nome. A comparação é a da
  // collation do banco: "9º ano a" e "9º Ano A" são o mesmo nome. `exceto`
  // é a própria turma no PATCH; no criar fica undefined, e o Prisma ignora
  // o filtro.
  //
  // shortcut: entre esta consulta e o INSERT outra requisição pode criar o
  // mesmo nome (o banco não tem um UNIQUE só das ativas); se duplicar na
  // prática, criar uma coluna gerada (NomeTurma quando Ativa, senão NULL)
  // com UNIQUE (ProfessorID, essa coluna) e tratar o P2002.
  private async exigirNomeLivre(professorId: string, nome: string, exceto?: string): Promise<void> {
    const outra = await this.banco.classesprof.findFirst({
      where: { professoresturmas: { ProfessorID: professorId }, NomeTurma: nome, Ativa: true, ClassID: { not: exceto } },
    });
    if (outra) {
      throw nomeEmUso();
    }
  }
}

// Funções soltas: não dependem do banco nem do Nest.

// Da linha do banco para a forma do contrato. Um lugar só monta, para as
// quatro rotas devolverem a mesma Turma.
function turmaNaForma(linha: TurmaComContagens, temCapa: boolean): Turma {
  const turma: Turma = {
    id: linha.ClassID,
    codigo: linha.Codigo,
    professorId: linha.professoresturmas?.ProfessorID ?? '',
    nome: linha.NomeTurma ?? '',
    totalAlunos: linha._count.alunosturmas,
    totalExercicios: linha._count.atribuicoesprof,
    temCapa,
    ativa: linha.Ativa,
    // Só a data ("2026-02-01"), como o contrato pede.
    dataCriacao: linha.Data_Criacao ? diaDe(linha.Data_Criacao) : '',
  };
  // periodo e capaSemente são opcionais no tipo: sem valor, nem aparecem.
  const periodo = montarPeriodo(linha.Ano, linha.Semestre);
  if (periodo !== '') {
    turma.periodo = periodo;
  }
  if (linha.Ano !== null) {
    turma.ano = linha.Ano;
  }
  if (linha.CapaSemente !== null) {
    turma.capaSemente = linha.CapaSemente;
  }
  return turma;
}

// Média com 1 casa decimal (ex.: 33.3), ou null sem amostra. Uma casa, e
// não inteira como nos relatórios, porque é o que o topo da tela de turma
// mostra (o mesmo mediaDecimal do mock).
function mediaComUmaCasa(numeros: number[]): number | null {
  if (numeros.length === 0) {
    return null;
  }
  const soma = numeros.reduce((total, numero) => total + numero, 0);
  return Math.round((soma / numeros.length) * 10) / 10;
}

// "2026 · 1º semestre". Vem pronto do back para a tela não montar texto.
// Com só um dos dois, sai só ele; sem nenhum, texto vazio (sem periodo).
function montarPeriodo(ano: number | null, semestre: number | null): string {
  const partes: string[] = [];
  if (ano !== null) {
    partes.push(String(ano));
  }
  if (semestre !== null) {
    partes.push(`${semestre}º semestre`);
  }
  return partes.join(' · ');
}

function sortearCodigo(): string {
  let codigo = '';
  for (let i = 0; i < TAMANHO_DO_CODIGO; i++) {
    // randomInt (do crypto), e não Math.random: o código é o que separa
    // um estranho do login da turma, então não pode ser previsível.
    codigo += ALFABETO_DO_CODIGO[randomInt(ALFABETO_DO_CODIGO.length)];
  }
  return codigo;
}

// Grava com um código sorteado. Se o banco recusar por repetição
// (ClassesProf.Codigo é UNIQUE), sorteia outro. Quem descobre a repetição
// é o próprio INSERT/UPDATE, e não uma consulta antes: entre as duas,
// outra requisição poderia pegar o mesmo código.
async function comCodigoNovo<T>(gravar: (codigo: string) => Promise<T>): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await gravar(sortearCodigo());
    } catch (erro) {
      // P2002 é o código do Prisma para "violou um UNIQUE".
      const repetido = erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';
      if (!repetido || tentativa === TENTATIVAS_DE_CODIGO) {
        throw erro;
      }
    }
  }
}

// A semente que desenha a capa. Qualquer inteiro serve; a tela só a usa
// para o desenho sair sempre igual para a mesma turma.
function sortearCapa(): number {
  return randomInt(1, 1_000_000);
}

// Nome aparado e com espaço repetido do meio reduzido a um, como o login
// faz com o nome do aluno: "9º  Ano A " e "9º Ano A" são a mesma turma.
function nomeDaTurma(valor: unknown): string {
  if (typeof valor !== 'string') {
    throw dadosInvalidos('Informe o nome da turma.');
  }
  const nome = valor.trim().replace(/\s+/g, ' ');
  if (nome.length < NOME_MINIMO || nome.length > NOME_MAXIMO) {
    throw dadosInvalidos(`O nome da turma precisa ter de ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres.`);
  }
  if (temCaractereDeControle(nome)) {
    throw dadosInvalidos('O nome da turma tem caracteres inválidos.');
  }
  return nome;
}

// Opcional: sem ano, grava NULL.
function anoDaTurma(valor: unknown): number | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  if (!cabeNoInt(valor)) {
    throw dadosInvalidos('O ano precisa ser um número inteiro.');
  }
  return valor;
}

// Opcional: sem semestre, grava NULL.
// Obrigatório na criação (v10). Turmas antigas, de antes da regra, seguem com NULL.
function semestreDaTurma(valor: unknown): number {
  if (valor !== 1 && valor !== 2) {
    throw dadosInvalidos('O semestre precisa ser 1 ou 2.');
  }
  return valor;
}

function capaDaTurma(valor: unknown): number {
  if (!cabeNoInt(valor)) {
    throw dadosInvalidos('A semente da capa precisa ser um número inteiro.');
  }
  return valor;
}

function ativaDaTurma(valor: unknown): boolean {
  if (typeof valor !== 'boolean') {
    throw dadosInvalidos('O campo ativa precisa ser true ou false.');
  }
  return valor;
}

function cabeNoInt(valor: unknown): valor is number {
  return Number.isInteger(valor) && (valor as number) >= MENOR_INT && (valor as number) <= MAIOR_INT;
}

// Os erros, no corpo que o contrato define para todo erro: { mensagem, codigo }.
//
// O contrato só diz "409"; o código segue o padrão de CATEGORIA_DUPLICADA.
export function semCapa(): NotFoundException {
  return new NotFoundException({ mensagem: 'Esta turma não tem imagem de capa.', codigo: 'NAO_ENCONTRADO' });
}

function nomeEmUso(): ConflictException {
  return new ConflictException({ mensagem: 'Você já tem uma turma com esse nome.', codigo: 'TURMA_DUPLICADA' });
}
