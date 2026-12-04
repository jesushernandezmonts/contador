#nullable enable

using System;
using System.Collections.Generic;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TimeTracker.Contracts;

/// <summary>
/// Converts PascalCase C# enums to snake_case JSON strings matching TypeScript literal unions.
/// </summary>
public sealed class SnakeCaseEnumConverter : JsonConverterFactory
{
    public override bool CanConvert(Type typeToConvert) => typeToConvert.IsEnum;

    public override JsonConverter CreateConverter(Type typeToConvert, JsonSerializerOptions options)
    {
        if (typeToConvert == typeof(RdpSessionState)) return new SnakeCaseEnumJsonConverter<RdpSessionState>();
        if (typeToConvert == typeof(ActivityEventType)) return new SnakeCaseEnumJsonConverter<ActivityEventType>();
        if (typeToConvert == typeof(ClassificationMethod)) return new SnakeCaseEnumJsonConverter<ClassificationMethod>();
        if (typeToConvert == typeof(DailyBlockOrigin)) return new SnakeCaseEnumJsonConverter<DailyBlockOrigin>();
        if (typeToConvert == typeof(DailyBlockStatus)) return new SnakeCaseEnumJsonConverter<DailyBlockStatus>();
        if (typeToConvert == typeof(IdleResolutionAction)) return new SnakeCaseEnumJsonConverter<IdleResolutionAction>();
        if (typeToConvert == typeof(UserRole)) return new SnakeCaseEnumJsonConverter<UserRole>();
        if (typeToConvert == typeof(DailyBlockReconcileAction)) return new SnakeCaseEnumJsonConverter<DailyBlockReconcileAction>();
        throw new NotSupportedException($"Enum type {typeToConvert} is not registered in the NativeAOT-safe converter.");
    }

    private sealed class SnakeCaseEnumJsonConverter<TEnum> : JsonConverter<TEnum>
        where TEnum : struct, Enum
    {
        private static readonly Dictionary<TEnum, string> EnumToWire = BuildEnumToWire();
        private static readonly Dictionary<string, TEnum> WireToEnum = BuildWireToEnum();

        public override TEnum Read(
            ref Utf8JsonReader reader,
            Type typeToConvert,
            JsonSerializerOptions options)
        {
            if (reader.TokenType != JsonTokenType.String)
            {
                throw new JsonException($"Expected string token for enum {typeof(TEnum).Name}.");
            }

            var raw = reader.GetString() ?? string.Empty;
            if (WireToEnum.TryGetValue(raw, out var value))
            {
                return value;
            }

            throw new JsonException($"Unknown value '{raw}' for enum {typeof(TEnum).Name}.");
        }

        public override void Write(
            Utf8JsonWriter writer,
            TEnum value,
            JsonSerializerOptions options)
        {
            if (EnumToWire.TryGetValue(value, out var wireValue))
            {
                writer.WriteStringValue(wireValue);
                return;
            }

            writer.WriteStringValue(ToSnakeCase(value.ToString()));
        }

        private static Dictionary<TEnum, string> BuildEnumToWire()
        {
            var map = new Dictionary<TEnum, string>();
            foreach (var member in Enum.GetValues<TEnum>())
            {
                map[member] = ToSnakeCase(member.ToString());
            }

            return map;
        }

        private static Dictionary<string, TEnum> BuildWireToEnum()
        {
            var map = new Dictionary<string, TEnum>(StringComparer.OrdinalIgnoreCase);
            foreach (var member in Enum.GetValues<TEnum>())
            {
                var snake = ToSnakeCase(member.ToString());
                map[snake] = member;
                map[member.ToString()] = member;
            }

            return map;
        }

        private static string ToSnakeCase(string input)
        {
            if (string.IsNullOrEmpty(input))
            {
                return input;
            }

            var sb = new StringBuilder(input.Length + 4);
            for (var i = 0; i < input.Length; i++)
            {
                var ch = input[i];
                if (char.IsUpper(ch))
                {
                    if (i > 0)
                    {
                        sb.Append('_');
                    }

                    sb.Append(char.ToLowerInvariant(ch));
                }
                else
                {
                    sb.Append(ch);
                }
            }

            return sb.ToString();
        }
    }
}

/// <summary>
/// Shared System.Text.Json serializer options aligned with TypeScript contracts.
/// </summary>
public static class TimeTrackerJsonOptions
{
    public static readonly JsonSerializerOptions Default = CreateDefault();

    private static JsonSerializerOptions CreateDefault()
    {
        var options = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            PropertyNameCaseInsensitive = true,
            DefaultIgnoreCondition = JsonIgnoreCondition.Never,
            WriteIndented = false,
        };
        options.Converters.Add(new SnakeCaseEnumConverter());
        return options;
    }
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum RdpSessionState
{
    Active,
    Locked,
    Disconnected,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum ActivityEventType
{
    ActivitySample,
    IdleStarted,
    IdleResumed,
    SessionLocked,
    SessionUnlocked,
    SessionDisconnected,
    SessionReconnected,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum ClassificationMethod
{
    FolderPath,
    SystemHeader,
    ClientAlias,
    TemporalInheritance,
    Manual,
    Unclassified,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum DailyBlockOrigin
{
    Automatic,
    Adjusted,
    Manual,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum DailyBlockStatus
{
    Pending,
    Confirmed,
    Discarded,
    Merged,
    Split,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum IdleResolutionAction
{
    Discard,
    KeepPrevious,
    ReassignOffline,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum UserRole
{
    Admin,
    Supervisor,
    Accountant,
}

[JsonConverter(typeof(SnakeCaseEnumConverter))]
public enum DailyBlockReconcileAction
{
    Confirm,
    Reassign,
    Merge,
    Split,
    EditTime,
    Discard,
}

public static class ProcessIds
{
    public const string Nominas = "nominas";
    public const string Constancias32D = "constancias_32d";
    public const string Contabilidad = "contabilidad";
    public const string DeterminacionImpuestos = "determinacion_impuestos";
    public const string DefensaFiscal = "defensa_fiscal";
}

public static class TrackerLimits
{
    public const int DefaultSamplingIntervalSeconds = 2;
    public const int MinIdleThresholdSeconds = 180;
    public const int MaxIdleThresholdSeconds = 600;
    public const int DefaultIdleThresholdSeconds = 300;
    public const int MinTemporalInheritanceSeconds = 60;
    public const int MaxTemporalInheritanceSeconds = 300;
    public const int DefaultTemporalInheritanceSeconds = 300;
}

/// <summary>
/// Privacy-safe metadata sample captured by the C# RDP Local Agent.
/// Never includes screenshots, keystrokes, cell contents, or form inputs.
/// </summary>
public sealed record ActivityEvent(
    [property: JsonPropertyName("eventId")] string EventId,
    [property: JsonPropertyName("userId")] string UserId,
    [property: JsonPropertyName("rdpSessionId")] string RdpSessionId,
    [property: JsonPropertyName("machineName")] string MachineName,
    [property: JsonPropertyName("rdpSessionState")] RdpSessionState RdpSessionState,
    [property: JsonPropertyName("eventType")] ActivityEventType EventType,
    [property: JsonPropertyName("capturedAtUtc")] DateTimeOffset CapturedAtUtc,
    [property: JsonPropertyName("durationSeconds")] int DurationSeconds,
    [property: JsonPropertyName("processName")] string? ProcessName,
    [property: JsonPropertyName("windowTitle")] string WindowTitle,
    [property: JsonPropertyName("filePath")] string? FilePath,
    [property: JsonPropertyName("browserUrl")] string? BrowserUrl,
    [property: JsonPropertyName("browserTabTitle")] string? BrowserTabTitle,
    [property: JsonPropertyName("idleSeconds")] int IdleSeconds,
    [property: JsonPropertyName("isIdle")] bool IsIdle
);

/// <summary>
/// Accounting workflow process definition used for parallel process classification.
/// </summary>
public sealed record ProcessCatalogItem(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("description")] string Description,
    [property: JsonPropertyName("processNames")] IReadOnlyList<string> ProcessNames,
    [property: JsonPropertyName("urlPatterns")] IReadOnlyList<string> UrlPatterns,
    [property: JsonPropertyName("titleKeywords")] IReadOnlyList<string> TitleKeywords,
    [property: JsonPropertyName("isActive")] bool IsActive,
    [property: JsonPropertyName("sortOrder")] int SortOrder
);

/// <summary>
/// Per-client cascading classification rules (Levels 1-3 + Stage 2 learned patterns).
/// </summary>
public sealed record ClientRule(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("clientId")] string ClientId,
    [property: JsonPropertyName("clientName")] string ClientName,
    [property: JsonPropertyName("rfc")] string? Rfc,
    [property: JsonPropertyName("folderPaths")] IReadOnlyList<string> FolderPaths,
    [property: JsonPropertyName("aspelCompanyCodes")] IReadOnlyList<string> AspelCompanyCodes,
    [property: JsonPropertyName("portalIdentifiers")] IReadOnlyList<string> PortalIdentifiers,
    [property: JsonPropertyName("aliases")] IReadOnlyList<string> Aliases,
    [property: JsonPropertyName("learnedPatterns")] IReadOnlyList<string> LearnedPatterns,
    [property: JsonPropertyName("priority")] int Priority,
    [property: JsonPropertyName("isActive")] bool IsActive,
    [property: JsonPropertyName("updatedAtUtc")] DateTimeOffset UpdatedAtUtc
);

/// <summary>
/// Aggregated resource detail shown when expanding a consolidated DailyBlock.
/// </summary>
public sealed record BlockEvidenceItem(
    [property: JsonPropertyName("processName")] string ProcessName,
    [property: JsonPropertyName("windowTitle")] string WindowTitle,
    [property: JsonPropertyName("filePath")] string? FilePath,
    [property: JsonPropertyName("browserUrl")] string? BrowserUrl,
    [property: JsonPropertyName("durationSeconds")] int DurationSeconds
);

public sealed record MeetingActivityDetails(
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("modality")] string Modality,
    [property: JsonPropertyName("medium")] string? Medium,
    [property: JsonPropertyName("contact")] string? Contact,
    [property: JsonPropertyName("description")] string Description
);

/// <summary>
/// Consolidated activity block keyed by [userId + dateKey + clientId + processId].
/// </summary>
public sealed record DailyBlock(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("userId")] string UserId,
    [property: JsonPropertyName("dateKey")] string DateKey,
    [property: JsonPropertyName("clientId")] string? ClientId,
    [property: JsonPropertyName("clientName")] string ClientName,
    [property: JsonPropertyName("processId")] string? ProcessId,
    [property: JsonPropertyName("processName")] string ProcessName,
    [property: JsonPropertyName("classificationMethod")] ClassificationMethod ClassificationMethod,
    [property: JsonPropertyName("classificationConfidence")] double ClassificationConfidence,
    [property: JsonPropertyName("origin")] DailyBlockOrigin Origin,
    [property: JsonPropertyName("status")] DailyBlockStatus Status,
    [property: JsonPropertyName("totalSeconds")] int TotalSeconds,
    [property: JsonPropertyName("automaticSeconds")] int AutomaticSeconds,
    [property: JsonPropertyName("manualAdjustmentSeconds")] int ManualAdjustmentSeconds,
    [property: JsonPropertyName("adjustmentReason")] string? AdjustmentReason,
    [property: JsonPropertyName("notes")] string? Notes,
    [property: JsonPropertyName("toolsUsed")] IReadOnlyList<string> ToolsUsed,
    [property: JsonPropertyName("evidenceItems")] IReadOnlyList<BlockEvidenceItem> EvidenceItems,
    [property: JsonPropertyName("sourceEventIds")] IReadOnlyList<string> SourceEventIds,
    [property: JsonPropertyName("mergedFromBlockIds")] IReadOnlyList<string> MergedFromBlockIds,
    [property: JsonPropertyName("splitFromBlockId")] string? SplitFromBlockId,
    [property: JsonPropertyName("firstActivityAtUtc")] DateTimeOffset FirstActivityAtUtc,
    [property: JsonPropertyName("lastActivityAtUtc")] DateTimeOffset LastActivityAtUtc,
    [property: JsonPropertyName("confirmedAtUtc")] DateTimeOffset? ConfirmedAtUtc,
    [property: JsonPropertyName("confirmedByUserId")] string? ConfirmedByUserId,
    [property: JsonPropertyName("updatedAtUtc")] DateTimeOffset UpdatedAtUtc,
    [property: JsonPropertyName("activityDetails")] MeetingActivityDetails? ActivityDetails = null
);

/// <summary>
/// Finalized, validated accounting time entry persisted for costing and billing reports.
/// </summary>
public sealed record TimeEntry(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("userId")] string UserId,
    [property: JsonPropertyName("clientId")] string ClientId,
    [property: JsonPropertyName("clientName")] string ClientName,
    [property: JsonPropertyName("processId")] string ProcessId,
    [property: JsonPropertyName("processName")] string ProcessName,
    [property: JsonPropertyName("dateKey")] string DateKey,
    [property: JsonPropertyName("durationMinutes")] int DurationMinutes,
    [property: JsonPropertyName("durationSeconds")] int DurationSeconds,
    [property: JsonPropertyName("origin")] DailyBlockOrigin Origin,
    [property: JsonPropertyName("sourceBlockId")] string? SourceBlockId,
    [property: JsonPropertyName("toolsUsed")] IReadOnlyList<string> ToolsUsed,
    [property: JsonPropertyName("notes")] string? Notes,
    [property: JsonPropertyName("adjustmentReason")] string? AdjustmentReason,
    [property: JsonPropertyName("billable")] bool Billable,
    [property: JsonPropertyName("confirmedByUserId")] string ConfirmedByUserId,
    [property: JsonPropertyName("confirmedAtUtc")] DateTimeOffset ConfirmedAtUtc,
    [property: JsonPropertyName("createdAtUtc")] DateTimeOffset CreatedAtUtc,
    [property: JsonPropertyName("updatedAtUtc")] DateTimeOffset UpdatedAtUtc
);

/// <summary>
/// Main-platform compatible user profile model.
/// </summary>
public sealed record AppUser(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("email")] string Email,
    [property: JsonPropertyName("displayName")] string DisplayName,
    [property: JsonPropertyName("role")] UserRole Role,
    [property: JsonPropertyName("isActive")] bool IsActive,
    [property: JsonPropertyName("assignedClientIds")] IReadOnlyList<string> AssignedClientIds,
    [property: JsonPropertyName("createdAtUtc")] DateTimeOffset CreatedAtUtc,
    [property: JsonPropertyName("updatedAtUtc")] DateTimeOffset UpdatedAtUtc
);

/// <summary>
/// Main-platform compatible client catalog model extended with tracker rules.
/// </summary>
public sealed record Client(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("legalName")] string? LegalName,
    [property: JsonPropertyName("rfc")] string? Rfc,
    [property: JsonPropertyName("isActive")] bool IsActive,
    [property: JsonPropertyName("folderPaths")] IReadOnlyList<string> FolderPaths,
    [property: JsonPropertyName("aspelCompanyCodes")] IReadOnlyList<string> AspelCompanyCodes,
    [property: JsonPropertyName("portalIdentifiers")] IReadOnlyList<string> PortalIdentifiers,
    [property: JsonPropertyName("aliases")] IReadOnlyList<string> Aliases,
    [property: JsonPropertyName("createdAtUtc")] DateTimeOffset CreatedAtUtc,
    [property: JsonPropertyName("updatedAtUtc")] DateTimeOffset UpdatedAtUtc
);

/// <summary>
/// Administrator-configurable operational thresholds for the tracker and engine.
/// </summary>
public sealed record TrackerSettings(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("idleThresholdSeconds")] int IdleThresholdSeconds,
    [property: JsonPropertyName("temporalInheritanceWindowSeconds")] int TemporalInheritanceWindowSeconds,
    [property: JsonPropertyName("samplingIntervalSeconds")] int SamplingIntervalSeconds,
    [property: JsonPropertyName("messagingProcessNames")] IReadOnlyList<string> MessagingProcessNames,
    [property: JsonPropertyName("messagingUrlDomains")] IReadOnlyList<string> MessagingUrlDomains,
    [property: JsonPropertyName("updatedAtUtc")] DateTimeOffset UpdatedAtUtc,
    [property: JsonPropertyName("updatedByUserId")] string UpdatedByUserId
);

/// <summary>
/// User decision emitted when returning from an idle period.
/// </summary>
public sealed record IdleResolutionPayload(
    [property: JsonPropertyName("eventId")] string EventId,
    [property: JsonPropertyName("userId")] string UserId,
    [property: JsonPropertyName("idleStartedAtUtc")] DateTimeOffset IdleStartedAtUtc,
    [property: JsonPropertyName("idleEndedAtUtc")] DateTimeOffset IdleEndedAtUtc,
    [property: JsonPropertyName("idleSeconds")] int IdleSeconds,
    [property: JsonPropertyName("action")] IdleResolutionAction Action,
    [property: JsonPropertyName("targetClientId")] string? TargetClientId,
    [property: JsonPropertyName("targetProcessId")] string? TargetProcessId,
    [property: JsonPropertyName("notes")] string? Notes
);

/// <summary>
/// Batch payload uploaded from the C# RDP Agent RAM buffer / encrypted outbox.
/// </summary>
public sealed record EventBatchIngestRequest(
    [property: JsonPropertyName("userId")] string UserId,
    [property: JsonPropertyName("machineName")] string MachineName,
    [property: JsonPropertyName("rdpSessionId")] string RdpSessionId,
    [property: JsonPropertyName("events")] IReadOnlyList<ActivityEvent> Events,
    [property: JsonPropertyName("batchId")] string? BatchId = null
);

public sealed record EventBatchIngestResponse(
    [property: JsonPropertyName("acceptedEventIds")] IReadOnlyList<string> AcceptedEventIds,
    [property: JsonPropertyName("rejectedEventIds")] IReadOnlyList<string> RejectedEventIds,
    [property: JsonPropertyName("updatedBlockIds")] IReadOnlyList<string> UpdatedBlockIds,
    [property: JsonPropertyName("processedAtUtc")] DateTimeOffset ProcessedAtUtc
);
