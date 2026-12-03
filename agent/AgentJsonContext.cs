using System.Text.Json.Serialization;
using TimeTracker.Contracts;

namespace ProTime.LocalAgent;

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(AgentConfig))]
[JsonSerializable(typeof(ActivityEvent))]
[JsonSerializable(typeof(EventBatchIngestRequest))]
[JsonSerializable(typeof(EventBatchIngestResponse))]
internal partial class AgentJsonContext : JsonSerializerContext { }
