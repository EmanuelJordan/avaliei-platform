from __future__ import annotations

from enum import Enum
from datetime import datetime
from typing import List, Optional, Literal, Dict, Any

from pydantic import BaseModel, Field, conint
from sqlalchemy import String, DateTime, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

QuestionType = Literal["multipla_escolha", "discursiva"]
DisciplinaId4 = conint(ge=1)

class SubmissionStatus(str, Enum):
    ENVIADA = "enviada"
    INTERPRETANDO_IA = "interpretando_ia"   # FASE 1: IA lendo o que o aluno escreveu
    INTERPRETADA = "interpretada"           # leitura pronta, aguardando o professor "seguir para correção"
    CORRIGINDO_IA = "corrigindo_ia"
    CORRIGIDA_PELA_IA = "corrigida_pela_ia"
    EM_REVISAO_PROFESSOR = "em_revisao_professor"
    FINALIZADA = "finalizada"
    ERRO = "erro"

# -------------------------
# SQLAlchemy base + tabela
# -------------------------
class Base(DeclarativeBase):
    pass

class SubmissionDB(Base):
    __tablename__ = "submissions"

    submission_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    status: Mapped[str] = mapped_column(String(40), default=SubmissionStatus.ENVIADA.value)

    # armazena tudo em JSON (texto) pra começar rápido
    payload_json: Mapped[str] = mapped_column(Text)
    result_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

# -------------------------
# Schemas de entrada
# -------------------------
from typing import List, Optional

class QuestionIn(BaseModel):
    id_questao: str
    enunciado: str
    enunciado_imagens: List[str] = []
    resposta_pdf_url: str
    valor_maximo: float
    gabarito: str
    tipo_questao: QuestionType
    id_disciplina: DisciplinaId4

class SubmissionCreate(BaseModel):
    id_escola: str
    nome_escola: Optional[str] = None
    id_professor: str
    nome_professor: Optional[str] = None
    id_prova: str
    id_aluno: str
    nome_aluno: str
    turma: str
    questoes: List[QuestionIn]

# -------------------------
# Schemas de saída
# -------------------------
class IAResult(BaseModel):
    nota_ia: float
    transcricao: str
    precisao_leitura: float = Field(ge=0, le=1)
    erros: List[str] = []
    recomendacoes: List[str] = []
    justificativa_correcao: str = ""
    modelo_ia: str
    versao_prompt: str
    gerado_em: datetime

class FinalResult(BaseModel):
    # Na correção manual a questão nasce sem nota (discursivas) — o professor preenche.
    nota_final: Optional[float] = None
    # Parecer do professor sobre a resolução do aluno — o produto central da correção
    # e o insumo da IA de insights. `feedback_professor` permanece para resultados legados.
    parecer: Optional[str] = None
    feedback_professor: Optional[str] = None
    ajustada: bool = False
    revisor_id: Optional[str] = None
    revisado_em: Optional[datetime] = None

class QuestionOut(BaseModel):
    id_questao: str
    valor_maximo: float
    id_disciplina: int
    tipo_questao: QuestionType
    ia: Optional[IAResult] = None
    final: Optional[FinalResult] = None
    needs_human_review: bool = False

class SubmissionOut(BaseModel):
    submission_id: str
    status: SubmissionStatus
    id_prova: str
    id_aluno: str
    nome_aluno: str
    turma: str
    questoes: List[QuestionOut]
    nota_total_final: Optional[float] = None
    created_at: datetime
    updated_at: datetime

# professor corrige/ajusta questão: nota e/ou parecer (campo ausente não sobrescreve).
# `feedback_professor` é aceito como sinônimo legado de `parecer`.
class TeacherPatchQuestion(BaseModel):
    nota_final: Optional[float] = None
    parecer: Optional[str] = None
    feedback_professor: Optional[str] = None
    revisor_id: str

# professor corrige a LEITURA da IA (transcrição/marcação) e dispara recorreção
# daquela questão. Use `transcricao` para discursivas, `letras` para múltipla escolha.
class TeacherRegradeQuestion(BaseModel):
    transcricao: Optional[str] = None
    letras: Optional[List[str]] = None