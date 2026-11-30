-- TECLAR v10 | Instalação nova no MySQL
-- MySQL 8.0.16 ou superior para validar as restrições CHECK.
-- Use este arquivo para começar com as categorias e configurações padrão.
-- Não há migração do v9 (só tinha dados de teste): instale do zero e rode o seed.
-- O banco de destino teclardb_v10 deve ser novo.

CREATE DATABASE teclardb_v10
    DEFAULT CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;
USE teclardb_v10;

-- Conta usada tanto no Solo quanto no painel de Professor.
CREATE TABLE teclardb_v10.users (
    ID VARCHAR(100) PRIMARY KEY,
    Nome VARCHAR(150) NOT NULL,
    Email VARCHAR(150) UNIQUE NOT NULL,
    GoogleID VARCHAR(100) UNIQUE NULL,
    SenhaHash VARCHAR(255) NULL,
    Data_Cadastro TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    Ativo BOOLEAN DEFAULT TRUE,
    Administrador BOOLEAN NOT NULL DEFAULT FALSE,
    Foto MEDIUMBLOB NULL,                   -- foto de perfil: WEBP quadrado de até 256×256 e 50 KB; NULL = as iniciais
    CONSTRAINT chk_users_login CHECK (GoogleID IS NOT NULL OR SenhaHash IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.categorias (
    ID INT AUTO_INCREMENT PRIMARY KEY,
    Nome VARCHAR(50) NOT NULL,
    Ativo BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.configuracoes (
    Chave VARCHAR(50) PRIMARY KEY,
    Valor VARCHAR(255) NOT NULL,
    Descricao VARCHAR(255)
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.campanhassolo (
    CampanhaID VARCHAR(100) PRIMARY KEY,
    JogadorID VARCHAR(100) NOT NULL,
    NivelAtual INT DEFAULT 1,
    XPTotal INT DEFAULT 0,
    Data_Criacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    Ativo BOOLEAN DEFAULT TRUE,
    CONSTRAINT uq_campanha_jogador UNIQUE (JogadorID),
    FOREIGN KEY (JogadorID) REFERENCES teclardb_v10.users(ID) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.exerciciossolo (
    ExerciseID VARCHAR(100) PRIMARY KEY,
    CategoriaID INT NULL,
    Titulo VARCHAR(100) NOT NULL,
    Texto TEXT NOT NULL,
    Dificuldade ENUM('facil','medio','dificil') NOT NULL DEFAULT 'facil',
    Tempo_Limite_Segundos INT DEFAULT 0,      -- 0 = sem limite
    Nivel INT NOT NULL DEFAULT 1,             -- nível pedagógico da lição
    Repeticoes INT NOT NULL DEFAULT 1,
    Ordem INT NOT NULL DEFAULT 0,
    NivelMinimo INT NOT NULL DEFAULT 1,
    XPConcessao INT NOT NULL DEFAULT 10,
    Ativo BOOLEAN NOT NULL DEFAULT TRUE,
    INDEX idx_solo_ordem (Ordem),
    FOREIGN KEY (CategoriaID) REFERENCES teclardb_v10.categorias(ID) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.sessionssolo (
    ID VARCHAR(100) PRIMARY KEY,
    CampanhaID VARCHAR(100) NOT NULL,
    ExerciseID VARCHAR(100) NOT NULL,
    WPM DECIMAL(5,2),
    Precisao DECIMAL(5,2),
    Acertos INT,
    Erros INT,
    Tempo_Gasto_Segundos INT,
    Concluida BOOLEAN NOT NULL DEFAULT TRUE,
    XPGanho INT NOT NULL DEFAULT 0,
    Data_Sessao TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
    TentativaID VARCHAR(100) NULL,           -- gerado pelo front; reenvio devolve o original
    INDEX idx_sessoes_solo_campanha (CampanhaID, Data_Sessao),
    CONSTRAINT uq_sessoes_solo_tentativa UNIQUE (CampanhaID, TentativaID),
    CONSTRAINT chk_sessoes_solo_medidas CHECK (
        (Precisao IS NULL OR Precisao BETWEEN 0 AND 100) AND (WPM IS NULL OR WPM >= 0)
        AND (Acertos IS NULL OR Acertos >= 0) AND (Erros IS NULL OR Erros >= 0)
        AND (Tempo_Gasto_Segundos IS NULL OR Tempo_Gasto_Segundos >= 0)),
    FOREIGN KEY (CampanhaID) REFERENCES teclardb_v10.campanhassolo(CampanhaID) ON DELETE CASCADE,
    FOREIGN KEY (ExerciseID) REFERENCES teclardb_v10.exerciciossolo(ExerciseID) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.classesprof (
    ClassID VARCHAR(100) PRIMARY KEY,
    Codigo VARCHAR(12) NOT NULL UNIQUE,
    NomeTurma VARCHAR(100),
    Ano INT NULL,
    Semestre INT NULL,                       -- NULL preserva turmas v9 sem período
    Ativa BOOLEAN NOT NULL DEFAULT TRUE,     -- FALSE = arquivada
    CapaSemente INT NULL,
    CapaImagem MEDIUMBLOB NULL,             -- WEBP de até 1200×400 e 150 KB; NULL = só o desenho da semente
    Data_Criacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_turma_semestre CHECK (Semestre IS NULL OR Semestre IN (1, 2))
) ENGINE=InnoDB;

-- O backend cria turma e vínculo juntos. Cada turma tem um responsável.
-- O professor pode criar várias turmas. Arquivar preserva o vínculo.
CREATE TABLE teclardb_v10.professoresturmas (
    ClassID VARCHAR(100) PRIMARY KEY,
    ProfessorID VARCHAR(100) NOT NULL,
    INDEX idx_professores_turmas_professor (ProfessorID),
    CONSTRAINT fk_professores_turmas_turma FOREIGN KEY (ClassID)
        REFERENCES teclardb_v10.classesprof(ClassID) ON DELETE CASCADE,
    CONSTRAINT fk_professores_turmas_conta FOREIGN KEY (ProfessorID)
        REFERENCES teclardb_v10.users(ID) ON DELETE RESTRICT,
    CONSTRAINT uq_professores_turmas_par UNIQUE (ClassID, ProfessorID)  -- alvo da FK de alunosturmas
) ENGINE=InnoDB;

-- Identificador usado pelo backend, inclusive no token do aluno.
CREATE TABLE teclardb_v10.alunos (
    ID VARCHAR(100) PRIMARY KEY
) ENGINE=InnoDB;

-- A matrícula: um aluno em uma turma. O mesmo AlunoID pode estar em turmas
-- diferentes; o par (ClassID, AlunoID) é único (a chave primária).
-- O aluno entra só com o código individual da matrícula: o login acha a
-- linha por TokenHash (SHA-256 do código). O código só fica cifrado (TokenCifrado),
-- para o professor responsável ver na aba Alunos.
CREATE TABLE teclardb_v10.alunosturmas (
    ClassID VARCHAR(100) NOT NULL,
    AlunoID VARCHAR(100) NOT NULL,
    ProfessorID VARCHAR(100) NOT NULL,       -- quem matriculou; tem de ser o responsável (FK no par)
    Nome VARCHAR(150) NOT NULL,
    TokenHash CHAR(64) NULL,                 -- SHA-256 em hexa do código de acesso; NULL = sem código emitido
    TokenCifrado VARCHAR(64) NULL,           -- o mesmo código em AES-256-GCM (chave derivada da DATABASE_URL, só no back); NULL = emitido antes da cifra
    SenhaHash VARCHAR(255) NULL,             -- sem uso desde o código de acesso (fica pelo histórico)
    SenhaProvisoriaHash VARCHAR(255) NULL,   -- sem uso desde o código de acesso
    SenhaProvisoriaExpira TIMESTAMP NULL,    -- sem uso desde o código de acesso
    DataMatricula TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PrimeiroAcesso TIMESTAMP NULL,           -- NULL = "Aguardando primeiro acesso"
    Ativo BOOLEAN NOT NULL DEFAULT TRUE,
    Foto MEDIUMBLOB NULL,                    -- foto de perfil da matrícula: WEBP quadrado de até 256×256 e 50 KB; NULL = as iniciais
    PRIMARY KEY (ClassID, AlunoID),
    INDEX idx_alunos_turmas_aluno (AlunoID),
    CONSTRAINT uq_aluno_turma_nome UNIQUE (ClassID, Nome),
    CONSTRAINT uq_alunos_turmas_token UNIQUE (TokenHash),
    CONSTRAINT fk_alunos_turmas_turma FOREIGN KEY (ClassID)
        REFERENCES teclardb_v10.classesprof(ClassID) ON DELETE RESTRICT,
    CONSTRAINT fk_alunos_turmas_aluno FOREIGN KEY (AlunoID)
        REFERENCES teclardb_v10.alunos(ID) ON DELETE CASCADE,
    CONSTRAINT fk_alunos_turmas_professor FOREIGN KEY (ProfessorID)
        REFERENCES teclardb_v10.users(ID) ON DELETE RESTRICT,
    CONSTRAINT fk_alunos_turmas_responsavel FOREIGN KEY (ClassID, ProfessorID)
        REFERENCES teclardb_v10.professoresturmas(ClassID, ProfessorID) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE teclardb_v10.exerciciosprof (
    ExerciseID VARCHAR(100) PRIMARY KEY,
    ProfessorID VARCHAR(100) NOT NULL,
    CategoriaID INT NULL,
    Titulo VARCHAR(100) NOT NULL,
    Texto TEXT NOT NULL,
    Dificuldade ENUM('facil','medio','dificil') NOT NULL DEFAULT 'facil',
    Tempo_Limite_Segundos INT DEFAULT 0,      -- 0 = sem limite
    Ativo BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (ProfessorID) REFERENCES teclardb_v10.users(ID) ON DELETE CASCADE,
    FOREIGN KEY (CategoriaID) REFERENCES teclardb_v10.categorias(ID) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Um exercício da biblioteca pode ser atribuído a várias turmas.
CREATE TABLE teclardb_v10.atribuicoesprof (
    ClassID VARCHAR(100) NOT NULL,
    ExerciseID VARCHAR(100) NOT NULL,
    Data_Atribuicao DATETIME DEFAULT CURRENT_TIMESTAMP,
    Prazo DATETIME NULL,
    -- Quantas vezes o aluno digita o texto, num bloco só (ver back/src/atribuicoes/repeticoes.ts).
    Repeticoes INT NOT NULL DEFAULT 1,
    PRIMARY KEY (ClassID, ExerciseID),
    CONSTRAINT chk_atribuicoes_repeticoes CHECK (Repeticoes BETWEEN 1 AND 5),
    FOREIGN KEY (ClassID) REFERENCES teclardb_v10.classesprof(ClassID) ON DELETE CASCADE,
    FOREIGN KEY (ExerciseID) REFERENCES teclardb_v10.exerciciosprof(ExerciseID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- O "post" da atividade (estilo página de tarefa do Moodle): título,
-- instruções em Markdown, links e anexos. Um por atribuição, e some com ela
-- (retirar a atividade da turma apaga o post, os links e os anexos).
-- AbertoEm NULL = aberta desde a atribuição; no futuro, o aluno não vê a
-- atividade até lá. O vencimento é AtribuicoesProf.Prazo.
CREATE TABLE teclardb_v10.atribuicoesposts (
    ClassID VARCHAR(100) NOT NULL,
    ExerciseID VARCHAR(100) NOT NULL,
    Titulo VARCHAR(150) NOT NULL,
    Instrucoes TEXT NULL,                    -- Markdown; a tela mostra como HTML sanitizado
    AbertoEm DATETIME NULL,
    DataAtualizacao DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (ClassID, ExerciseID),
    CONSTRAINT fk_posts_atribuicao FOREIGN KEY (ClassID, ExerciseID)
        REFERENCES teclardb_v10.atribuicoesprof(ClassID, ExerciseID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Até 5 links do post (só http/https, conferido no back).
CREATE TABLE teclardb_v10.atribuicoeslinks (
    ID INT AUTO_INCREMENT PRIMARY KEY,
    ClassID VARCHAR(100) NOT NULL,
    ExerciseID VARCHAR(100) NOT NULL,
    Ordem INT NOT NULL,
    Titulo VARCHAR(150) NOT NULL,
    URL VARCHAR(2000) NOT NULL,
    CONSTRAINT fk_links_post FOREIGN KEY (ClassID, ExerciseID)
        REFERENCES teclardb_v10.atribuicoesposts(ClassID, ExerciseID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Até 3 anexos do post, de até 2 MB (PDF, PNG, JPG, WEBP, DOCX; o tipo é
-- conferido pelo conteúdo no back). Conteudo só é lido no download.
CREATE TABLE teclardb_v10.atribuicoesanexos (
    ID VARCHAR(100) PRIMARY KEY,
    ClassID VARCHAR(100) NOT NULL,
    ExerciseID VARCHAR(100) NOT NULL,
    NomeArquivo VARCHAR(255) NOT NULL,
    Tipo VARCHAR(100) NOT NULL,
    Tamanho INT NOT NULL,
    Conteudo MEDIUMBLOB NOT NULL,
    DataEnvio DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_anexos_post (ClassID, ExerciseID),
    CONSTRAINT fk_anexos_post FOREIGN KEY (ClassID, ExerciseID)
        REFERENCES teclardb_v10.atribuicoesposts(ClassID, ExerciseID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- A FK composta obriga a sessão a usar a turma da matrícula.
-- O backend confere a atribuição ao salvar. Retirar uma atribuição preserva o histórico.
CREATE TABLE teclardb_v10.sessionsprof (
    ID VARCHAR(100) PRIMARY KEY,
    AlunoID VARCHAR(100) NOT NULL,
    ExerciseID VARCHAR(100) NOT NULL,
    ClassID VARCHAR(100) NOT NULL,
    WPM DECIMAL(5,2),
    Precisao DECIMAL(5,2),
    Acertos INT,
    Erros INT,
    Tempo_Gasto_Segundos INT,
    Concluida BOOLEAN NOT NULL DEFAULT TRUE,
    Data_Sessao TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
    TentativaID VARCHAR(100) NULL,           -- gerado pelo front; reenvio devolve o original
    INDEX idx_sessoes_prof_matricula (ClassID, AlunoID),
    CONSTRAINT uq_sessoes_prof_tentativa UNIQUE (ClassID, AlunoID, TentativaID),
    CONSTRAINT chk_sessoes_prof_medidas CHECK (
        (Precisao IS NULL OR Precisao BETWEEN 0 AND 100) AND (WPM IS NULL OR WPM >= 0)
        AND (Acertos IS NULL OR Acertos >= 0) AND (Erros IS NULL OR Erros >= 0)
        AND (Tempo_Gasto_Segundos IS NULL OR Tempo_Gasto_Segundos >= 0)),
    INDEX idx_sessoes_prof_aluno (AlunoID, Data_Sessao),
    INDEX idx_sessoes_prof_turma (ClassID, Data_Sessao),
    CONSTRAINT fk_sessoes_prof_matricula FOREIGN KEY (ClassID, AlunoID)
        REFERENCES teclardb_v10.alunosturmas(ClassID, AlunoID) ON DELETE CASCADE,
    FOREIGN KEY (ExerciseID) REFERENCES teclardb_v10.exerciciosprof(ExerciseID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Dados iniciais para uma instalação nova.
INSERT INTO teclardb_v10.categorias (Nome) VALUES
    ('Textos gerais'),
    ('Programacao'),
    ('Ortografia'),
    ('Numeros e simbolos'),
    ('Literatura');

INSERT INTO teclardb_v10.configuracoes (Chave, Valor, Descricao) VALUES
    ('wpm_meta_padrao',              '40',  'Meta de palavras por minuto'),
    ('precisao_minima',              '90',  'Precisao minima em porcentagem'),
    ('tempo_limite_padrao_segundos', '60',  'Tempo limite padrao de um exercicio'),
    ('xp_por_nivel',                 '200', 'XP necessario para subir de nivel'),
    ('licoes_por_nivel',             '3',   'Licoes distintas por nivel escolar');
