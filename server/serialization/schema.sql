/*
  Ramko Track — configurable label serialization (MSSQL)

  Production sequence allocation MUST run on the server against these tables.
  The React designer only stamps {{generatedCode}} (and other fields) after
  allocateAndGenerateLabelCode() returns. Never SELECT MAX(...) + 1.
*/

IF OBJECT_ID(N'dbo.GeneratedLabelCodes', N'U') IS NULL
AND OBJECT_ID(N'dbo.SerialCounters', N'U') IS NULL
AND OBJECT_ID(N'dbo.SerializationSegments', N'U') IS NULL
AND OBJECT_ID(N'dbo.SerializationProfiles', N'U') IS NULL
AND OBJECT_ID(N'dbo.LabelTypes', N'U') IS NULL
  PRINT N'Creating serialization schema…';

/* ---------- LabelTypes ---------- */
IF OBJECT_ID(N'dbo.LabelTypes', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.LabelTypes (
    LabelTypeId     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_LabelTypes PRIMARY KEY,
    LabelTypeCode   NVARCHAR(64)     NOT NULL,
    LabelTypeName   NVARCHAR(200)    NOT NULL,
    TemplateId      NVARCHAR(128)    NULL,
    IsActive        BIT              NOT NULL CONSTRAINT DF_LabelTypes_IsActive DEFAULT (1),
    CreatedAt       DATETIME2(3)     NOT NULL CONSTRAINT DF_LabelTypes_CreatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedAt       DATETIME2(3)     NOT NULL CONSTRAINT DF_LabelTypes_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT UQ_LabelTypes_Code UNIQUE (LabelTypeCode)
  );
END
GO

/* ---------- SerializationProfiles ---------- */
IF OBJECT_ID(N'dbo.SerializationProfiles', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.SerializationProfiles (
    SerializationProfileId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SerializationProfiles PRIMARY KEY,
    LabelTypeId            INT           NOT NULL,
    ProfileName            NVARCHAR(200) NOT NULL,
    TotalLength            INT           NOT NULL,
    ResetPolicy            NVARCHAR(32)  NOT NULL,
    SequenceLength         INT           NOT NULL,
    StartingValue          INT           NOT NULL CONSTRAINT DF_SerProfiles_Start DEFAULT (1),
    OverflowPolicy         NVARCHAR(32)  NOT NULL CONSTRAINT DF_SerProfiles_Overflow DEFAULT (N'BLOCK'),
    /* GLOBAL = GeneratedCode unique worldwide; PER_LABEL_TYPE = LabelTypeId+GeneratedCode */
    UniquenessScope        NVARCHAR(32)  NOT NULL CONSTRAINT DF_SerProfiles_Uniq DEFAULT (N'GLOBAL'),
    IsActive               BIT           NOT NULL CONSTRAINT DF_SerProfiles_IsActive DEFAULT (1),
    CreatedAt              DATETIME2(3)  NOT NULL CONSTRAINT DF_SerProfiles_CreatedAt DEFAULT (SYSUTCDATETIME()),
    UpdatedAt              DATETIME2(3)  NOT NULL CONSTRAINT DF_SerProfiles_UpdatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_SerProfiles_LabelType
      FOREIGN KEY (LabelTypeId) REFERENCES dbo.LabelTypes (LabelTypeId),
    CONSTRAINT CK_SerProfiles_ResetPolicy CHECK (ResetPolicy IN (
      N'NEVER', N'DAILY', N'YEARLY', N'PER_PART', N'PER_PART_PER_DAY',
      N'PER_JOB', N'PER_LOT', N'PER_PART_PER_LOT'
    )),
    CONSTRAINT CK_SerProfiles_Overflow CHECK (OverflowPolicy IN (N'BLOCK')),
    CONSTRAINT CK_SerProfiles_Uniq CHECK (UniquenessScope IN (N'GLOBAL', N'PER_LABEL_TYPE')),
    CONSTRAINT CK_SerProfiles_Lengths CHECK (
      TotalLength > 0 AND SequenceLength > 0 AND StartingValue >= 0
    )
  );
  CREATE INDEX IX_SerProfiles_LabelType_Active
    ON dbo.SerializationProfiles (LabelTypeId, IsActive);
END
GO

/* ---------- SerializationSegments ---------- */
IF OBJECT_ID(N'dbo.SerializationSegments', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.SerializationSegments (
    SegmentId              INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SerializationSegments PRIMARY KEY,
    SerializationProfileId INT           NOT NULL,
    Position               INT           NOT NULL,
    SegmentType            NVARCHAR(32)  NOT NULL,
    SourceField            NVARCHAR(128) NULL,
    FixedValue             NVARCHAR(128) NULL,
    Length                 INT           NOT NULL,
    PaddingCharacter       NCHAR(1)      NOT NULL CONSTRAINT DF_SerSeg_PadChar DEFAULT (N'0'),
    PaddingDirection       NVARCHAR(8)   NOT NULL CONSTRAINT DF_SerSeg_PadDir DEFAULT (N'LEFT'),
    DateFormat             NVARCHAR(64)  NULL,
    TransformRule          NVARCHAR(64)  NULL,
    CONSTRAINT FK_SerSeg_Profile
      FOREIGN KEY (SerializationProfileId) REFERENCES dbo.SerializationProfiles (SerializationProfileId),
    CONSTRAINT UQ_SerSeg_Profile_Position UNIQUE (SerializationProfileId, Position),
    CONSTRAINT CK_SerSeg_Type CHECK (SegmentType IN (
      N'FIELD', N'FIXED_TEXT', N'YEAR', N'MONTH', N'DAY',
      N'JULIAN_DAY', N'JULIAN_YEAR', N'SEQUENCE'
    )),
    CONSTRAINT CK_SerSeg_PadDir CHECK (PaddingDirection IN (N'LEFT', N'RIGHT')),
    CONSTRAINT CK_SerSeg_Length CHECK (Length > 0)
  );
END
GO

/* ---------- SerialCounters ---------- */
IF OBJECT_ID(N'dbo.SerialCounters', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.SerialCounters (
    SerialCounterId        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SerialCounters PRIMARY KEY,
    SerializationProfileId INT            NOT NULL,
    ScopeKey               NVARCHAR(512)  NOT NULL,
    CurrentValue           INT            NOT NULL,
    LastAllocatedAt        DATETIME2(3)   NULL,
    RowVersion             ROWVERSION     NOT NULL,
    CONSTRAINT FK_SerCounters_Profile
      FOREIGN KEY (SerializationProfileId) REFERENCES dbo.SerializationProfiles (SerializationProfileId),
    CONSTRAINT UQ_SerCounters_Profile_Scope UNIQUE (SerializationProfileId, ScopeKey)
  );
END
GO

/* ---------- PrintedLabels / PrintJobs (minimal print audit) ---------- */
IF OBJECT_ID(N'dbo.PrintJobs', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PrintJobs (
    PrintJobId     BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PrintJobs PRIMARY KEY,
    LabelTypeId    INT           NOT NULL,
    RequestedBy    NVARCHAR(128) NULL,
    Quantity       INT           NOT NULL,
    Status         NVARCHAR(32)  NOT NULL CONSTRAINT DF_PrintJobs_Status DEFAULT (N'COMPLETED'),
    CreatedAt      DATETIME2(3)  NOT NULL CONSTRAINT DF_PrintJobs_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_PrintJobs_LabelType
      FOREIGN KEY (LabelTypeId) REFERENCES dbo.LabelTypes (LabelTypeId)
  );
END
GO

IF OBJECT_ID(N'dbo.PrintedLabels', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PrintedLabels (
    PrintedLabelId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PrintedLabels PRIMARY KEY,
    PrintJobId     BIGINT        NOT NULL,
    LabelTypeId    INT           NOT NULL,
    RowIndex       INT           NOT NULL,
    CreatedAt      DATETIME2(3)  NOT NULL CONSTRAINT DF_PrintedLabels_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_PrintedLabels_Job
      FOREIGN KEY (PrintJobId) REFERENCES dbo.PrintJobs (PrintJobId),
    CONSTRAINT FK_PrintedLabels_LabelType
      FOREIGN KEY (LabelTypeId) REFERENCES dbo.LabelTypes (LabelTypeId)
  );
END
GO

/* ---------- GeneratedLabelCodes ---------- */
IF OBJECT_ID(N'dbo.GeneratedLabelCodes', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.GeneratedLabelCodes (
    GeneratedLabelCodeId   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_GeneratedLabelCodes PRIMARY KEY,
    PrintedLabelId         BIGINT        NOT NULL,
    LabelTypeId            INT           NOT NULL,
    SerializationProfileId INT           NOT NULL,
    GeneratedCode          NVARCHAR(128) NOT NULL,
    ScopeKey               NVARCHAR(512) NOT NULL,
    SequenceValue          INT           NOT NULL,
    CodeComponentsJson     NVARCHAR(MAX) NOT NULL,
    CreatedAt              DATETIME2(3)  NOT NULL CONSTRAINT DF_GenCodes_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_GenCodes_PrintedLabel
      FOREIGN KEY (PrintedLabelId) REFERENCES dbo.PrintedLabels (PrintedLabelId),
    CONSTRAINT FK_GenCodes_LabelType
      FOREIGN KEY (LabelTypeId) REFERENCES dbo.LabelTypes (LabelTypeId),
    CONSTRAINT FK_GenCodes_Profile
      FOREIGN KEY (SerializationProfileId) REFERENCES dbo.SerializationProfiles (SerializationProfileId)
  );
  /* Default business rule: globally unique generated codes */
  CREATE UNIQUE INDEX UQ_GenCodes_GeneratedCode
    ON dbo.GeneratedLabelCodes (GeneratedCode);
  /* Optional alternate model (enable only if business allows reuse across types):
     CREATE UNIQUE INDEX UQ_GenCodes_LabelType_Code
       ON dbo.GeneratedLabelCodes (LabelTypeId, GeneratedCode);
     DROP INDEX UQ_GenCodes_GeneratedCode ON dbo.GeneratedLabelCodes;
  */
  CREATE INDEX IX_GenCodes_Profile_Scope
    ON dbo.GeneratedLabelCodes (SerializationProfileId, ScopeKey);
END
GO

/*
  Allocation lock pattern (application uses these semantics):

  BEGIN TRAN;
    SELECT CurrentValue
    FROM dbo.SerialCounters WITH (UPDLOCK, HOLDLOCK)
    WHERE SerializationProfileId = @ProfileId AND ScopeKey = @ScopeKey;

    -- insert if missing, then increment, render, insert GeneratedLabelCodes + PrintedLabels
  COMMIT;
*/

/* ---------- PrintAudit (who / what / when — mirrors PrintTrace Sheet) ---------- */
IF OBJECT_ID(N'dbo.PrintAudit', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PrintAudit (
    PrintAuditId   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PrintAudit PRIMARY KEY,
    EventId        NVARCHAR(64)   NOT NULL,
    PrintedAt      DATETIME2(3)   NOT NULL,
    [User]         NVARCHAR(128)  NOT NULL,
    Role           NVARCHAR(64)   NULL,
    Station        NVARCHAR(128)  NULL,
    Action         NVARCHAR(64)   NOT NULL,
    LabelName      NVARCHAR(256)  NULL,
    Sku            NVARCHAR(128)  NULL,
    Part           NVARCHAR(128)  NULL,
    Serials        NVARCHAR(MAX)  NULL,
    Copies         INT            NULL,
    Printer        NVARCHAR(256)  NULL,
    Method         NVARCHAR(64)   NULL,
    Host           NVARCHAR(128)  NULL,
    Port           INT            NULL,
    Success        BIT            NULL,
    Detail         NVARCHAR(MAX)  NULL,
    JobId          NVARCHAR(128)  NULL,
    BatchId        NVARCHAR(128)  NULL,
    Source         NVARCHAR(64)   NULL,
    CreatedAt      DATETIME2(3)   NOT NULL CONSTRAINT DF_PrintAudit_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT UQ_PrintAudit_EventId UNIQUE (EventId)
  );
  CREATE INDEX IX_PrintAudit_PrintedAt ON dbo.PrintAudit (PrintedAt DESC);
  CREATE INDEX IX_PrintAudit_User ON dbo.PrintAudit ([User], PrintedAt DESC);
  CREATE INDEX IX_PrintAudit_Action ON dbo.PrintAudit (Action, PrintedAt DESC);
  CREATE INDEX IX_PrintAudit_Label ON dbo.PrintAudit (LabelName, PrintedAt DESC);
END
GO

/* ---------- Operators (print codes) + AppUsers (sign-in roster) ---------- */
IF OBJECT_ID(N'dbo.Operators', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Operators (
    OperatorId   NVARCHAR(80)  NOT NULL CONSTRAINT PK_Operators PRIMARY KEY,
    Name         NVARCHAR(64)  NOT NULL,
    CodeHash     CHAR(64)      NOT NULL,
    Active       BIT           NOT NULL CONSTRAINT DF_Operators_Active DEFAULT (1),
    CreatedAt    DATETIME2(3)  NOT NULL,
    UpdatedAt    DATETIME2(3)  NOT NULL,
    LastUsedAt   DATETIME2(3)  NULL,
    CreatedBy    NVARCHAR(64)  NULL,
    Source       NVARCHAR(64)  NULL,
    SyncedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_Operators_SyncedAt DEFAULT (SYSUTCDATETIME())
  );
  CREATE UNIQUE INDEX UX_Operators_CodeHash_Active
    ON dbo.Operators (CodeHash) WHERE Active = 1;
  CREATE INDEX IX_Operators_Name ON dbo.Operators (Name);
  CREATE INDEX IX_Operators_UpdatedAt ON dbo.Operators (UpdatedAt DESC);
END
GO

IF OBJECT_ID(N'dbo.AppUsers', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.AppUsers (
    Username     NVARCHAR(128) NOT NULL CONSTRAINT PK_AppUsers PRIMARY KEY,
    Role         NVARCHAR(64)  NOT NULL,
    Active       BIT           NOT NULL CONSTRAINT DF_AppUsers_Active DEFAULT (1),
    CreatedAt    DATETIME2(3)  NOT NULL,
    CreatedBy    NVARCHAR(128) NULL,
    Source       NVARCHAR(64)  NULL,
    EventId      NVARCHAR(64)  NULL,
    SyncedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_AppUsers_SyncedAt DEFAULT (SYSUTCDATETIME())
  );
  CREATE INDEX IX_AppUsers_Role ON dbo.AppUsers (Role, Active);
  CREATE INDEX IX_AppUsers_CreatedAt ON dbo.AppUsers (CreatedAt DESC);
END
GO
