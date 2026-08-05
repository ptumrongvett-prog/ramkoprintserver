/*
  allocateAndGenerateLabelCode — MSSQL transaction sketch

  Bind parameters from the application service after loading profile/segments
  and building @ScopeKey / rendering is done in application code (TypeScript
  engine). SQL owns only counter lock + inserts.
*/

-- 1) Lock or create counter
BEGIN TRAN;

DECLARE @ProfileId INT = @SerializationProfileId;
DECLARE @ScopeKey NVARCHAR(512) = @ScopeKeyIn;
DECLARE @StartingValue INT = @StartingValueIn;
DECLARE @Allocated INT;

IF NOT EXISTS (
  SELECT 1
  FROM dbo.SerialCounters WITH (UPDLOCK, HOLDLOCK)
  WHERE SerializationProfileId = @ProfileId AND ScopeKey = @ScopeKey
)
BEGIN
  INSERT INTO dbo.SerialCounters (SerializationProfileId, ScopeKey, CurrentValue, LastAllocatedAt)
  VALUES (@ProfileId, @ScopeKey, @StartingValue, SYSUTCDATETIME());
  SET @Allocated = @StartingValue;
END
ELSE
BEGIN
  UPDATE dbo.SerialCounters WITH (UPDLOCK, HOLDLOCK)
  SET
    CurrentValue = CurrentValue + 1,
    LastAllocatedAt = SYSUTCDATETIME()
  WHERE SerializationProfileId = @ProfileId AND ScopeKey = @ScopeKey;

  SELECT @Allocated = CurrentValue
  FROM dbo.SerialCounters WITH (UPDLOCK, HOLDLOCK)
  WHERE SerializationProfileId = @ProfileId AND ScopeKey = @ScopeKey;
END

-- Application renders segments using @Allocated, validates lengths / overflow,
-- then continues inside the same transaction:

-- 2) Print job + printed label
-- INSERT dbo.PrintJobs ...; SET @PrintJobId = SCOPE_IDENTITY();
-- INSERT dbo.PrintedLabels ...; SET @PrintedLabelId = SCOPE_IDENTITY();

-- 3) Generated code (GLOBAL unique index rejects duplicates)
-- INSERT dbo.GeneratedLabelCodes (
--   PrintedLabelId, LabelTypeId, SerializationProfileId,
--   GeneratedCode, ScopeKey, SequenceValue, CodeComponentsJson
-- ) VALUES (...);

COMMIT TRAN;
SELECT @Allocated AS AllocatedValue;
