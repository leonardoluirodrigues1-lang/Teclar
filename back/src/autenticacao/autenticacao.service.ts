// A regra do grupo Autenticação (ver CONTRATO-API.md): o POST /auth/login,
// o POST /auth/aluno, o POST /auth/cadastro e o GET /auth/eu. O logout não
// tem regra (ver o controller).
//
// Duas entradas, uma por tabela:
//   conta (Users)          POST /auth/login { email, senha }
//   aluno (alunosturmas)   POST /auth/aluno { codigo }  -- o código de acesso
//                          individual que o professor entregou
// As duas respondem { token, usuario }.
//
// Credencial errada é sempre o mesmo 401 CREDENCIAIS, exista a conta ou
// não: qualquer pista transformaria o login num jeito de descobrir quem tem
// conta. O código do aluno não tem "quase certo": ou acha a matrícula, ou não.
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { BancoService } from '../banco/banco.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { problemaNaSenhaDaConta, problemaNoEmail, problemaNoNome } from './regras-do-cadastro.js';
import { hashDoCodigo, normalizarCodigoDeAcesso } from './codigo-de-acesso.js';
import { TentativasDeLogin } from './tentativas-de-login.js';
import { matriculaDoToken } from './token.js';
import type { ConteudoDoToken, Identidade, TipoDeLogin } from './token.js';
import { dadosInvalidos } from '../dados-invalidos.js';
import { bytesDaFoto, semFoto, type ImagemDaFoto } from '../foto.js';
import { webpComoDataUrl } from '../imagem-webp.js';

// O corpo como chega. Tudo unknown: vem da rede, e nada garante que a tela
// (ou quem chamar com curl) mandou texto.
export interface CorpoDoLogin {
  email?: unknown;
  senha?: unknown;
}

// A entrada do aluno: só o código de acesso.
export interface CorpoDaEntradaDoAluno {
  codigo?: unknown;
}

// O corpo do cadastro como chega (DadosCadastro no contrato). Tudo
// unknown, pelo mesmo motivo do CorpoDoLogin.
export interface CorpoDoCadastro {
  nome?: unknown;
  email?: unknown;
  senha?: unknown;
}

// A resposta, campo a campo como no contrato. Nada de hash, GoogleID ou
// Ativo: o que não está aqui não sai do back.
interface UsuarioConta {
  id: string;
  nome: string;
  email: string;
  tipo: 'conta';
  // Só existe se a conta tem campanha no Solo (como no mock): a tela usa
  // para abrir o lobby sem pedir a campanha de novo.
  campanhaAtiva?: string;
  // Tem foto de perfil: a tela pede GET /conta/foto; sem, mostra as iniciais.
  temFoto: boolean;
}

interface UsuarioAluno {
  id: string;
  nome: string;
  tipo: 'aluno';
  // A turma da matrícula do token (uma só), em lista: é a forma que o
  // contrato e a tela já usam.
  turmas: { id: string; nome: string; codigo: string }[];
  // Tem foto de perfil (GET /aluno/foto).
  temFoto: boolean;
}

export type Usuario = UsuarioConta | UsuarioAluno;

export interface RespostaLogin {
  token: string;
  usuario: Usuario;
}

// Custo do bcrypt ao gravar a senha do primeiro acesso: o mesmo do seed.
// O custo fica gravado dentro do hash, então comparar não depende dele.
const CUSTO_BCRYPT = 10;

// Códigos de acesso errados, por IP, no mesmo minuto (o esquema do login:
// em memória, só a falha conta). Acima das 5 senhas do login: a turma
// inteira sai pelo mesmo IP da escola e erra digitando, e o que se quer
// barrar é quem chuta códigos aos montes.
const MAXIMO_DE_CODIGOS_ERRADOS = 20;
const CODIGOS_DEMAIS = 'Muitos códigos errados seguidos. Espere um minuto e tente de novo.';

// Um hash bcrypt de verdade, de uma senha que ninguém sabe. Quando o e-mail
// não existe, a senha é comparada com ele mesmo assim: sem isso o "não
// existe" responderia em 1 ms e o "senha errada" em ~70 ms (o tempo do
// bcrypt), e a demora denunciaria quem existe.
const HASH_DE_NINGUEM = bcrypt.hashSync('nenhuma-senha-confere-com-este-hash', CUSTO_BCRYPT);

@Injectable()
export class AutenticacaoService {
  constructor(
    private readonly banco: BancoService,
    private readonly jwt: JwtService,
    private readonly tentativas: TentativasDeLogin,
  ) {}

  // O login com o contador de senhas erradas em volta (ver
  // tentativas-de-login.ts). A chave é IP + quem tenta entrar: numa escola
  // todos os alunos saem pelo mesmo IP, e contar só por IP bloquearia a
  // turma inteira pelos erros de um.
  entrar(corpo: CorpoDoLogin, ip: string): Promise<RespostaLogin> {
    return this.comLimite(`${ip}|${identidadeDoLogin(corpo)}`, () => this.autenticar(corpo));
  }

  // POST /auth/aluno: o aluno entra com o código de acesso da matrícula. O
  // contador é por IP (o código é a única coisa que ele manda).
  entrarComCodigo(corpo: CorpoDaEntradaDoAluno, ip: string): Promise<RespostaLogin> {
    return this.comLimite(`codigo|${ip}`, () => this.entrarComoAluno(normalizarCodigoDeAcesso(corpo?.codigo)), MAXIMO_DE_CODIGOS_ERRADOS, CODIGOS_DEMAIS);
  }

  private async comLimite(
    chave: string,
    autenticar: () => Promise<RespostaLogin>,
    maximo?: number,
    mensagem?: string,
  ): Promise<RespostaLogin> {
    this.tentativas.conferir(chave, maximo, mensagem);
    try {
      const resposta = await autenticar();
      this.tentativas.zerar(chave);
      return resposta;
    } catch (erro) {
      // Só o 401 (senha errada) é chute de senha; 400, 403, 404 e 409 não contam.
      if (erro instanceof UnauthorizedException) {
        this.tentativas.somarFalha(chave);
      }
      throw erro;
    }
  }

  private async autenticar(corpo: CorpoDoLogin): Promise<RespostaLogin> {
    // As pontas da senha são aparadas antes de tudo: senha colada costuma
    // trazer espaço ou quebra de linha no fim. É seguro porque nenhuma
    // senha de conta gravada tem espaço nas pontas (o cadastro recusa).
    const senha = String(corpo?.senha ?? '').trim();
    return this.entrarComoConta(normalizarEmail(corpo?.email), senha);
  }

  // Conta (Users)

  private async entrarComoConta(email: string, senha: string): Promise<RespostaLogin> {
    const conta = await this.banco.users.findUnique({
      where: { Email: email },
      // A campanha do Solo vem junto, pela relação users -> campanhassolo.
      // É uma só (UNIQUE em CampanhasSolo.JogadorID, banco v9), ou null.
      include: { campanhassolo: { select: { CampanhaID: true } } },
    });

    // Compara ANTES de olhar se a conta existe (ver HASH_DE_NINGUEM).
    // SenhaHash NULL é conta que só entra pelo Google: nenhuma senha serve.
    const senhaCerta = await senhaConfere(senha, conta?.SenhaHash ?? null);
    if (!conta || !senhaCerta) {
      throw credenciaisInvalidas();
    }
    // Só depois da senha certa: responder 403 para senha errada contaria
    // que o e-mail existe.
    if (conta.Ativo === false) {
      throw contaDesativada();
    }

    return { token: await this.emitirToken({ id: conta.ID, tipo: 'conta' }), usuario: usuarioDaConta(conta, await this.temFoto({ id: conta.ID, tipo: 'conta' })) };
  }

  // Cadastro (só conta: aluno não se cadastra, é importado pelo professor)

  async cadastrar(corpo: CorpoDoCadastro): Promise<RespostaLogin> {
    // Nome e e-mail são aparados (espaço nas pontas é sempre engano de
    // digitação). A senha NÃO: ver problemaNaSenhaDaConta.
    const nome = normalizarNome(corpo?.nome);
    const email = normalizarEmail(corpo?.email);
    const senha = String(corpo?.senha ?? '');

    const problema = problemaNoNome(nome) ?? problemaNoEmail(email) ?? problemaNaSenhaDaConta(senha);
    if (problema !== null) {
      throw dadosInvalidos(problema);
    }

    const hash = await bcrypt.hash(senha, CUSTO_BCRYPT);

    // O e-mail repetido é descoberto pelo próprio INSERT (Users.Email é
    // UNIQUE), e não por um findUnique antes: entre o "não existe" e o
    // INSERT, outra requisição poderia cadastrar o mesmo e-mail. Só o
    // banco responde isso sem essa janela.
    //
    // Cria só a linha em Users, como o contrato diz: a campanha do Solo
    // nasce quando a pessoa aperta o botão do lobby (POST /solo/campanha).
    let conta;
    try {
      conta = await this.banco.users.create({
        data: { ID: randomUUID(), Nome: nome, Email: email, SenhaHash: hash },
      });
    } catch (erro) {
      // P2002 é o código do Prisma para "violou um UNIQUE".
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002') {
        throw emailEmUso();
      }
      throw erro;
    }

    // Conta recém-criada não tem campanha: o usuario sai sem campanhaAtiva.
    const usuario = usuarioDaConta({ ...conta, campanhassolo: null }, false);
    return { token: await this.emitirToken({ id: conta.ID, tipo: 'conta' }), usuario };
  }

  // Quem sou eu (GET /auth/eu)

  // O dono do token, lido de novo do banco, na mesma forma do login. Lê do
  // banco, e não só do token, porque o token guarda só id e tipo — e
  // porque a conta pode ter sido desativada depois do login.
  quemSouEu(identidade: Identidade): Promise<Usuario> {
    if (identidade.tipo === 'aluno') {
      return this.alunoDoToken(identidade);
    }
    return this.contaDoToken(identidade.id);
  }

  // --- Configurações > Conta (perfil.controller.ts) ---------------------------

  // PATCH /conta: o nome da conta, com a regra e a forma do cadastro.
  async renomearConta(identidade: Identidade, corpo: { nome?: unknown }): Promise<Usuario> {
    const id = soConta(identidade);
    const nome = normalizarNome(corpo?.nome);
    const problema = problemaNoNome(nome);
    if (problema !== null) {
      throw dadosInvalidos(problema);
    }
    await this.banco.users.update({ where: { ID: id }, data: { Nome: nome } });
    return this.contaDoToken(id);
  }

  // POST /conta/senha: pede a senha atual. A nova segue a regra do cadastro
  // (8+, letra e número) e é gravada sem aparar, como lá.
  async trocarSenhaDaConta(identidade: Identidade, corpo: { senhaAtual?: unknown; novaSenha?: unknown }): Promise<void> {
    const id = soConta(identidade);
    const nova = String(corpo?.novaSenha ?? '');
    const problema = problemaNaSenhaDaConta(nova);
    if (problema !== null) {
      throw dadosInvalidos(problema);
    }
    const conta = await this.banco.users.findUnique({ where: { ID: id }, select: { SenhaHash: true } });
    await this.conferirSenhaAtual(`troca|conta|${id}`, String(corpo?.senhaAtual ?? ''), conta?.SenhaHash ?? null);
    await this.banco.users.update({ where: { ID: id }, data: { SenhaHash: await bcrypt.hash(nova, CUSTO_BCRYPT) } });
  }

  // --- Foto de perfil: PUT, GET e DELETE de /conta/foto e /aluno/foto ---------
  // Só a própria: o id sai do token, e o tipo do token tem de ser o da rota.

  async gravarFoto(identidade: Identidade, tipo: TipoDeLogin, corpo: { imagem?: unknown }): Promise<Usuario> {
    const id = tipo === 'conta' ? soConta(identidade) : soAluno(identidade);
    const Foto = bytesDaFoto(corpo?.imagem);
    if (tipo === 'conta') {
      await this.banco.users.update({ where: { ID: id }, data: { Foto } });
    } else {
      await this.banco.alunosturmas.update({ where: matriculaDoToken(identidade), data: { Foto } });
    }
    return this.quemSouEu(identidade);
  }

  async foto(identidade: Identidade, tipo: TipoDeLogin): Promise<ImagemDaFoto> {
    const id = tipo === 'conta' ? soConta(identidade) : soAluno(identidade);
    const linha =
      tipo === 'conta'
        ? await this.banco.users.findUnique({ where: { ID: id }, select: { Foto: true } })
        : await this.banco.alunosturmas.findUnique({ where: matriculaDoToken(identidade), select: { Foto: true } });
    if (!linha?.Foto) {
      throw semFoto();
    }
    return { imagem: webpComoDataUrl(linha.Foto) };
  }

  async apagarFoto(identidade: Identidade, tipo: TipoDeLogin): Promise<void> {
    const id = tipo === 'conta' ? soConta(identidade) : soAluno(identidade);
    if (tipo === 'conta') {
      await this.banco.users.update({ where: { ID: id }, data: { Foto: null } });
    } else {
      await this.banco.alunosturmas.update({ where: matriculaDoToken(identidade), data: { Foto: null } });
    }
  }

  // Se tem foto, sem trazer os bytes.
  private async temFoto(identidade: Identidade): Promise<boolean> {
    const quantas =
      identidade.tipo === 'conta'
        ? await this.banco.users.count({ where: { ID: identidade.id, Foto: { not: null } } })
        : await this.banco.alunosturmas.count({ where: { ...matriculaDoToken(identidade).ClassID_AlunoID, Foto: { not: null } } });
    return quantas > 0;
  }

  // A senha atual errada é 400, e não 401: o 401 derruba a sessão na tela.
  // Conta no mesmo contador do login (5 erradas = 429 por um tempo), por
  // quem está trocando.
  private async conferirSenhaAtual(chave: string, senhaAtual: string, hash: string | null): Promise<void> {
    this.tentativas.conferir(chave);
    if (!(await senhaConfere(senhaAtual, hash))) {
      this.tentativas.somarFalha(chave);
      throw new BadRequestException({ mensagem: 'A senha atual não confere.', codigo: 'SENHA_ATUAL_INCORRETA' });
    }
    this.tentativas.zerar(chave);
  }

  private async contaDoToken(id: string): Promise<UsuarioConta> {
    const conta = await this.banco.users.findUnique({
      where: { ID: id },
      include: { campanhassolo: { select: { CampanhaID: true } } },
    });
    // Conta apagada ou desativada depois do login: a assinatura do token
    // ainda confere, mas a sessão acabou. É o mesmo 401 do token vencido,
    // para a tela voltar ao login — e lá a pessoa recebe o motivo de
    // verdade (403 CONTA_INATIVA).
    if (!conta || conta.Ativo === false) {
      throw tokenInvalido();
    }
    return usuarioDaConta(conta, await this.temFoto({ id, tipo: 'conta' }));
  }

  private async alunoDoToken(identidade: Identidade): Promise<UsuarioAluno> {
    const aluno = await this.banco.alunosturmas.findUnique({ where: matriculaDoToken(identidade), include: TURMA_DO_ALUNO });
    // Mesmo raciocínio da conta: aluno removido, desativado, ou com a
    // turma arquivada depois do login perde a sessão.
    if (!aluno || aluno.Ativo === false || aluno.classesprof.Ativa === false) {
      throw tokenInvalido();
    }
    return usuarioDoAluno(aluno, await this.temFoto(identidade));
  }

  // Aluno (a matrícula em alunosturmas)

  // O código acha a matrícula pelo hash. Código que não existe (ou que o
  // professor já trocou) é 401 e soma no contador do IP.
  private async entrarComoAluno(codigo: string): Promise<RespostaLogin> {
    const aluno =
      codigo === ''
        ? null
        : await this.banco.alunosturmas.findUnique({ where: { TokenHash: hashDoCodigo(codigo) }, include: TURMA_DO_ALUNO });
    if (!aluno) {
      throw new UnauthorizedException({ mensagem: 'Código de acesso inválido.', codigo: 'CREDENCIAIS' });
    }
    exigirAlunoLiberado(aluno);

    // Primeiro acesso: a matrícula sai de "Aguardando primeiro acesso".
    // PrimeiroAcesso null no filtro: só o primeiro grava a data.
    await this.banco.alunosturmas.updateMany({
      where: { ClassID: aluno.ClassID, AlunoID: aluno.AlunoID, PrimeiroAcesso: null },
      data: { PrimeiroAcesso: new Date() },
    });
    const identidade: Identidade = { id: aluno.AlunoID, tipo: 'aluno', turma: aluno.ClassID };
    return { token: await this.emitirToken(identidade), usuario: usuarioDoAluno(aluno, await this.temFoto(identidade)) };
  }

  private emitirToken(identidade: Identidade): Promise<string> {
    const conteudo: ConteudoDoToken = { sub: identidade.id, tipo: identidade.tipo };
    if (identidade.turma) {
      conteudo.turma = identidade.turma;
    }
    return this.jwt.signAsync(conteudo);
  }
}

// A turma que vem junto da matrícula, no login e no /auth/eu.
const TURMA_DO_ALUNO = { classesprof: { select: { ClassID: true, NomeTurma: true, Codigo: true, Ativa: true } } } as const;

// A matrícula com a turma, como as duas consultas acima devolvem.
interface AlunoEncontrado {
  AlunoID: string;
  Nome: string;
  Ativo: boolean;
  classesprof: { ClassID: string; NomeTurma: string | null; Codigo: string; Ativa: boolean };
}

// O mínimo de Users que a resposta precisa, com a campanha (null sem).
interface ContaComCampanha {
  ID: string;
  Nome: string;
  Email: string;
  campanhassolo: { CampanhaID: string } | null;
}

// O `usuario` de conta. Um lugar só monta, para o login, o cadastro e o
// /auth/eu não divergirem no formato.
function usuarioDaConta(conta: ContaComCampanha, temFoto: boolean): UsuarioConta {
  const usuario: UsuarioConta = { id: conta.ID, nome: conta.Nome, email: conta.Email, tipo: 'conta', temFoto };
  const campanha = conta.campanhassolo;
  if (campanha) {
    usuario.campanhaAtiva = campanha.CampanhaID;
  }
  return usuario;
}

// O `usuario` de aluno, igual no login e no /auth/eu.
function usuarioDoAluno(aluno: AlunoEncontrado, temFoto: boolean): UsuarioAluno {
  return {
    id: aluno.AlunoID,
    nome: aluno.Nome,
    tipo: 'aluno',
    turmas: [{ id: aluno.classesprof.ClassID, nome: aluno.classesprof.NomeTurma ?? '', codigo: aluno.classesprof.Codigo }],
    temFoto,
  };
}

// Funções soltas: não dependem do banco nem do Nest.

// E-mail sem espaço nas pontas e minúsculo, como o mock e a tela fazem.
function normalizarEmail(valor: unknown): string {
  return String(valor ?? '').trim().toLowerCase();
}

// O nome sem espaço nas pontas e com os espaços repetidos do meio reduzidos
// a um — a forma em que o cadastro grava.
function normalizarNome(valor: unknown): string {
  return String(valor ?? '').trim().replace(/\s+/g, ' ');
}

// Quem o corpo do login diz ser: a chave do contador de senhas erradas.
function identidadeDoLogin(corpo: CorpoDoLogin): string {
  return `conta|${normalizarEmail(corpo?.email)}`;
}

// Compara a senha com o hash. Sem hash, compara com HASH_DE_NINGUEM para
// gastar o mesmo tempo, e responde false.
async function senhaConfere(senha: string, hash: string | null): Promise<boolean> {
  if (hash === null) {
    await bcrypt.compare(senha, HASH_DE_NINGUEM);
    return false;
  }
  return bcrypt.compare(senha, hash);
}

// Matrícula desativada ou turma arquivada: 403, com o mesmo código
// CONTA_INATIVA que a tela já trata.
function exigirAlunoLiberado(aluno: AlunoEncontrado): void {
  if (aluno.classesprof.Ativa === false) {
    throw new ForbiddenException({ mensagem: 'Esta turma foi arquivada.', codigo: 'CONTA_INATIVA' });
  }
  if (aluno.Ativo === false) {
    throw contaDesativada();
  }
}

// Os erros do login, no corpo que o contrato define para todo erro:
// { mensagem, codigo }. O Nest devolve o objeto passado tal como está.
function credenciaisInvalidas(): UnauthorizedException {
  return new UnauthorizedException({ mensagem: 'Credenciais inválidas.', codigo: 'CREDENCIAIS' });
}

// As rotas de Configurações > Conta são só da conta (o aluno não tem e-mail nem nome próprio para trocar).
function soConta(identidade: Identidade): string {
  if (identidade.tipo !== 'conta') {
    throw new ForbiddenException({ mensagem: 'Rota só para contas.', codigo: 'TIPO_INVALIDO' });
  }
  return identidade.id;
}

function soAluno(identidade: Identidade): string {
  if (identidade.tipo !== 'aluno') {
    throw new ForbiddenException({ mensagem: 'Rota só para alunos.', codigo: 'TIPO_INVALIDO' });
  }
  return identidade.id;
}

function contaDesativada(): ForbiddenException {
  return new ForbiddenException({ mensagem: 'Conta desativada.', codigo: 'CONTA_INATIVA' });
}

function emailEmUso(): ConflictException {
  return new ConflictException({ mensagem: 'Este e-mail já tem conta.', codigo: 'EMAIL_EM_USO' });
}

// O mesmo corpo do 401 do GuardaDoToken: para a tela, conta que sumiu
// depois do login é igual a token vencido.
function tokenInvalido(): UnauthorizedException {
  return new UnauthorizedException({ mensagem: 'Token inválido ou expirado.', codigo: 'TOKEN_INVALIDO' });
}
