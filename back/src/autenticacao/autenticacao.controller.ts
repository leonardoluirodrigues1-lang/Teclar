// As rotas HTTP do grupo Autenticação. Só recebe e devolve: a regra está
// no AutenticacaoService. As do contrato: login, aluno, cadastro, eu e logout.
import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Post, Req, UseGuards } from '@nestjs/common';
import { AutenticacaoService } from './autenticacao.service.js';
import type { CorpoDaEntradaDoAluno, CorpoDoCadastro, CorpoDoLogin, RespostaLogin, Usuario } from './autenticacao.service.js';
import { GuardaDoToken } from './guarda-do-token.js';
import type { RequisicaoComIdentidade } from './guarda-do-token.js';

@Controller('auth')
export class AutenticacaoController {
  constructor(private readonly autenticacao: AutenticacaoService) {}

  // Rota pública: não passa pelo GuardaDoToken (é ela que dá o token).
  // @HttpCode porque o Nest responde POST com 201 (criado), e o contrato
  // diz 200: o login não cria recurso nenhum.
  // O IP vai para o contador de senhas erradas (ver tentativas-de-login.ts);
  // com o trust proxy do main.ts, é o IP de quem chamou, não o do proxy.
  @Post('login')
  @HttpCode(HttpStatus.OK)
  entrar(@Body() corpo: CorpoDoLogin, @Ip() ip: string): Promise<RespostaLogin> {
    return this.autenticacao.entrar(corpo, ip);
  }

  // Pública: o aluno entra com o código de acesso individual da matrícula.
  @Post('aluno')
  @HttpCode(HttpStatus.OK)
  entrarComCodigo(@Body() corpo: CorpoDaEntradaDoAluno, @Ip() ip: string): Promise<RespostaLogin> {
    return this.autenticacao.entrarComCodigo(corpo, ip);
  }

  // Pública, como o login. Aqui sim se cria um recurso, mas o contrato diz
  // 200: a resposta é a mesma RespostaLogin do login, e a tela trata as
  // duas pelo mesmo caminho.
  @Post('cadastro')
  @HttpCode(HttpStatus.OK)
  cadastrar(@Body() corpo: CorpoDoCadastro): Promise<RespostaLogin> {
    return this.autenticacao.cadastrar(corpo);
  }

  // A primeira rota protegida: o GuardaDoToken roda antes e, se o token
  // vale, deixa a identidade em req.identidade. Sem token válido a
  // requisição nem chega aqui (401 TOKEN_INVALIDO).
  @Get('eu')
  @UseGuards(GuardaDoToken)
  eu(@Req() requisicao: RequisicaoComIdentidade): Promise<Usuario> {
    return this.autenticacao.quemSouEu(requisicao.identidade);
  }

  // Pública de propósito (ver o contrato): um 401 aqui derrubaria a tela no
  // meio da saída. Não faz nada no back — quem apaga a sessão é o front.
  // ponytail: o JWT continua valendo até vencer (8h). Para o logout
  // invalidar o token de verdade, falta uma lista de tokens revogados no
  // banco, conferida pelo GuardaDoToken.
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  sair(): void {}
}
