using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Net.Http.Json;
using Microsoft.Data.Sqlite;
using TimeTracker.Contracts;
using ActivityEvent = TimeTracker.Contracts.ActivityEvent;

namespace ProTime.LocalAgent;

internal static class Program
{
    private static async Task<int> Main()
    {
        if (!OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS()) { Console.Error.WriteLine("Este agente requiere Windows o macOS."); return 2; }
        try
        {
            var config = await AgentConfig.LoadWithRemoteAsync();
            FirebaseAuthSession? authSession = null;
            if (!string.IsNullOrWhiteSpace(config.FirebaseApiKey)
                && !string.IsNullOrWhiteSpace(config.Email)
                && !string.IsNullOrWhiteSpace(config.Password))
            {
                authSession = await FirebaseAuthSession.SignInAsync(config.FirebaseApiKey, config.Email, config.Password);
                config = config with { UserId = authSession.LocalId, FirebaseAuthToken = authSession.CurrentIdToken };
                Console.WriteLine($"Sesión Firebase Auth iniciada para {config.Email} (uid: {config.UserId}).");
            }
            var key = DatabaseKey.LoadOrCreate(config.DatabasePath + ".key");
            await using var store = new OutboxStore(config.DatabasePath, key);
            CryptographicOperations.ZeroMemory(key);
            var uploader = new Uploader(store, config, authSession);
            IActivityCapture capture = OperatingSystem.IsWindows()
                ? new ActivityCapture(store, uploader, config, new BrowserUrlReader(config.BrowserUrlReaderPath))
                : new MacActivityCapture(store, uploader, config);
            using (capture)
            {
            Console.WriteLine($"Agente iniciado para {config.UserId}; sesión {capture.SessionId}. Ctrl+C para cerrar.");
                Console.CancelKeyPress += (_, e) => { e.Cancel = true; capture.Stop(); };
                capture.Run();
            }
            await uploader.FlushAsync();
            return 0;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }
}

internal sealed record AgentConfig(string UserId, string SyncUrl, string? FirebaseAuthToken, int IdleThresholdSeconds, int SamplingIntervalSeconds, string DatabasePath, string BrowserUrlReaderPath, string? FirebaseApiKey = null, string? Email = null, string? Password = null)
{
    public static AgentConfig Load()
    {
        var baseDir = OperatingSystem.IsMacOS()
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Library", "Application Support")
            : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var dir = Path.Combine(baseDir, "ProTime", "Agent");
        Directory.CreateDirectory(dir);
        var file = Path.Combine(dir, "config.json");
        var syncUrl = Environment.GetEnvironmentVariable("PROTIME_SYNC_URL")
            ?? "http://127.0.0.1:5001/demo-timetracker/us-central1/ingestActivityEvents";
        var defaults = new AgentConfig(Environment.UserName, syncUrl, null,
            TrackerLimits.DefaultIdleThresholdSeconds, TrackerLimits.DefaultSamplingIntervalSeconds, Path.Combine(dir, "outbox.sqlite"), Path.Combine(AppContext.BaseDirectory,"UrlReader","ProTime.UrlReader.exe"));
        if (!File.Exists(file)) File.WriteAllText(file, JsonSerializer.Serialize(defaults, AgentJsonContext.Default.AgentConfig));
        var config = JsonSerializer.Deserialize(File.ReadAllText(file), AgentJsonContext.Default.AgentConfig) ?? defaults;
        var hasAuthCreds = !string.IsNullOrWhiteSpace(config.FirebaseApiKey)
            && !string.IsNullOrWhiteSpace(config.Email)
            && !string.IsNullOrWhiteSpace(config.Password);
        if (!hasAuthCreds && string.IsNullOrWhiteSpace(config.UserId)) throw new InvalidDataException("Config.UserId es obligatorio cuando no se configuran firebaseApiKey/email/password.");
        if (config.IdleThresholdSeconds is < TrackerLimits.MinIdleThresholdSeconds or > TrackerLimits.MaxIdleThresholdSeconds) throw new InvalidDataException("IdleThresholdSeconds debe estar entre 180 y 600.");
        if (config.SamplingIntervalSeconds is < 1 or > 60) throw new InvalidDataException("SamplingIntervalSeconds debe estar entre 1 y 60.");
        if (!Uri.TryCreate(config.SyncUrl, UriKind.Absolute, out _)) throw new InvalidDataException("SyncUrl debe ser una URL absoluta.");
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(config.DatabasePath))!);
        return config;
    }

    public static async Task<AgentConfig> LoadWithRemoteAsync()
    {
        var config = Load();
        if (string.IsNullOrWhiteSpace(config.FirebaseAuthToken)) return config;
        try
        {
            var baseUri = config.SyncUrl.Replace("/ingestActivityEvents", "/getAgentConfig", StringComparison.OrdinalIgnoreCase);
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            using var req = new HttpRequestMessage(HttpMethod.Post, baseUri)
            {
                Content = new StringContent("{\"data\":{}}", Encoding.UTF8, "application/json")
            };
            req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", config.FirebaseAuthToken);
            using var res = await http.SendAsync(req);
            if (!res.IsSuccessStatusCode) return config;
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            if (doc.RootElement.TryGetProperty("result", out var result) &&
                result.TryGetProperty("idleThresholdMinutes", out var minsProp) &&
                minsProp.TryGetInt32(out var mins))
            {
                var secs = Math.Clamp(mins * 60, TrackerLimits.MinIdleThresholdSeconds, TrackerLimits.MaxIdleThresholdSeconds);
                return config with { IdleThresholdSeconds = secs };
            }
        }
        catch { /* Offline fallback to local config.json */ }
        return config;
    }
}

internal static class DatabaseKey
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("ProTime.LocalAgent.SQLite.v1");
    public static byte[] LoadOrCreate(string path)
    {
        if (OperatingSystem.IsMacOS()) return MacKeychain.LoadOrCreate(path);
        if (File.Exists(path)) return ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser);
        var key = RandomNumberGenerator.GetBytes(32);
        File.WriteAllBytes(path, ProtectedData.Protect(key, Entropy, DataProtectionScope.CurrentUser));
        return key;
    }
}

internal sealed class OutboxStore : IAsyncDisposable
{
    private readonly SqliteConnection _db;
    private readonly SemaphoreSlim _gate = new(1, 1);
    public OutboxStore(string path, byte[] key)
    {
        SQLitePCL.Batteries_V2.Init();
        _db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadWriteCreate, Pooling = false }.ToString());
        _db.Open();
        using var cmd = _db.CreateCommand();
        cmd.CommandText = $"PRAGMA key = \"x'{Convert.ToHexString(key)}'\""; cmd.ExecuteNonQuery();
        using (var verify = _db.CreateCommand()) { verify.CommandText = "PRAGMA cipher_version"; if (verify.ExecuteScalar() is not string version || string.IsNullOrWhiteSpace(version)) throw new InvalidOperationException("SQLiteCipher no está cargado; no se creará una cola sin cifrar."); }
        cmd.CommandText = "PRAGMA cipher_memory_security=ON; PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS outbox(event_id TEXT PRIMARY KEY, payload TEXT NOT NULL, created_utc TEXT NOT NULL);";
        cmd.ExecuteNonQuery();
    }
    public async Task EnqueueAsync(IReadOnlyCollection<ActivityEvent> events)
    {
        if (events.Count == 0) return;
        await _gate.WaitAsync();
        try
        {
            using var tx = _db.BeginTransaction();
            foreach (var item in events)
            {
                using var cmd = _db.CreateCommand(); cmd.Transaction = tx;
                cmd.CommandText = "INSERT OR IGNORE INTO outbox(event_id,payload,created_utc) VALUES($id,$payload,$created)";
                cmd.Parameters.AddWithValue("$id", item.EventId); cmd.Parameters.AddWithValue("$payload", JsonSerializer.Serialize(item, AgentJsonContext.Default.ActivityEvent)); cmd.Parameters.AddWithValue("$created", item.CapturedAtUtc.ToString("O")); cmd.ExecuteNonQuery();
            }
            tx.Commit();
        }
        finally { _gate.Release(); }
    }
    public async Task<IReadOnlyList<ActivityEvent>> ReadBatchAsync(int limit = 200)
    {
        await _gate.WaitAsync();
        try
        {
            using var cmd = _db.CreateCommand(); cmd.CommandText = "SELECT payload FROM outbox ORDER BY created_utc LIMIT $limit"; cmd.Parameters.AddWithValue("$limit", limit);
            using var reader = cmd.ExecuteReader(); var rows = new List<ActivityEvent>();
            while (reader.Read()) { var item = JsonSerializer.Deserialize(reader.GetString(0), AgentJsonContext.Default.ActivityEvent); if (item is not null) rows.Add(item); }
            return rows;
        }
        finally { _gate.Release(); }
    }
    public async Task DeleteAsync(IEnumerable<string> ids)
    {
        await _gate.WaitAsync();
        try
        {
            using var tx = _db.BeginTransaction();
            foreach (var id in ids) { using var cmd = _db.CreateCommand(); cmd.Transaction = tx; cmd.CommandText = "DELETE FROM outbox WHERE event_id=$id"; cmd.Parameters.AddWithValue("$id", id); cmd.ExecuteNonQuery(); }
            tx.Commit();
        }
        finally { _gate.Release(); }
    }
    public async ValueTask DisposeAsync() { await _db.DisposeAsync(); _gate.Dispose(); }
}

internal sealed class FirebaseAuthSession
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };
    private readonly SemaphoreSlim _refreshLock = new(1, 1);
    private readonly string _apiKey;
    private string _idToken;
    private string _refreshToken;
    private DateTimeOffset _refreshAtUtc;

    private FirebaseAuthSession(string apiKey, string idToken, string refreshToken, string localId, int expiresInSeconds)
    {
        _apiKey = apiKey;
        _idToken = idToken;
        _refreshToken = refreshToken;
        LocalId = localId;
        _refreshAtUtc = ComputeRefreshAt(expiresInSeconds);
    }

    public string LocalId { get; }
    public string CurrentIdToken => _idToken;

    private static DateTimeOffset ComputeRefreshAt(int expiresInSeconds)
    {
        var windowSeconds = Math.Min(3000, Math.Max(60, expiresInSeconds - 600));
        return DateTimeOffset.UtcNow.AddSeconds(windowSeconds);
    }

    public static async Task<FirebaseAuthSession> SignInAsync(string apiKey, string email, string password)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        var url = $"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={Uri.EscapeDataString(apiKey)}";
        var payload = JsonSerializer.Serialize(new { email, password, returnSecureToken = true });
        using var res = await http.PostAsync(url, new StringContent(payload, Encoding.UTF8, "application/json"));
        var body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"Firebase Auth signInWithPassword falló ({(int)res.StatusCode}): {body}");
        }
        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;
        var idToken = root.GetProperty("idToken").GetString() ?? throw new InvalidOperationException("Falta idToken en respuesta de Firebase Auth.");
        var refreshToken = root.GetProperty("refreshToken").GetString() ?? throw new InvalidOperationException("Falta refreshToken en respuesta de Firebase Auth.");
        var localId = root.GetProperty("localId").GetString() ?? throw new InvalidOperationException("Falta localId en respuesta de Firebase Auth.");
        var expiresIn = root.TryGetProperty("expiresIn", out var expProp) && int.TryParse(expProp.GetString(), out var parsed) ? parsed : 3600;
        return new FirebaseAuthSession(apiKey, idToken, refreshToken, localId, expiresIn);
    }

    public async Task<string> GetValidIdTokenAsync(bool forceRefresh = false)
    {
        if (!forceRefresh && DateTimeOffset.UtcNow < _refreshAtUtc) return _idToken;
        await _refreshLock.WaitAsync();
        try
        {
            if (!forceRefresh && DateTimeOffset.UtcNow < _refreshAtUtc) return _idToken;
            var url = $"https://securetoken.googleapis.com/v1/token?key={Uri.EscapeDataString(_apiKey)}";
            using var form = new FormUrlEncodedContent([
                new KeyValuePair<string, string>("grant_type", "refresh_token"),
                new KeyValuePair<string, string>("refresh_token", _refreshToken)
            ]);
            using var res = await _http.PostAsync(url, form);
            var body = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
            {
                throw new HttpRequestException($"Firebase Auth refresh falló ({(int)res.StatusCode}): {body}");
            }
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            _idToken = root.GetProperty("id_token").GetString() ?? _idToken;
            if (root.TryGetProperty("refresh_token", out var rtProp) && !string.IsNullOrWhiteSpace(rtProp.GetString()))
            {
                _refreshToken = rtProp.GetString()!;
            }
            var expiresIn = root.TryGetProperty("expires_in", out var expProp) && int.TryParse(expProp.GetString(), out var parsed) ? parsed : 3600;
            _refreshAtUtc = ComputeRefreshAt(expiresIn);
            Console.WriteLine("Token de Firebase Auth renovado automáticamente.");
            return _idToken;
        }
        finally
        {
            _refreshLock.Release();
        }
    }
}

internal sealed class Uploader(OutboxStore store, AgentConfig config, FirebaseAuthSession? authSession = null)
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private readonly HttpClient _controlHttp = new() { Timeout = TimeSpan.FromSeconds(3) };
    private readonly SemaphoreSlim _sync = new(1, 1);
    private long _retryAfterUtcTicks;
    private long _controlPollAfterUtcTicks;
    private int? _remotePaused;
    private readonly SemaphoreSlim _controlPoll = new(1, 1);
    private int _failures;
    private Task<string?> GetBearerTokenAsync(bool forceRefresh = false) =>
        authSession is not null
            ? authSession.GetValidIdTokenAsync(forceRefresh).ContinueWith<string?>(t => t.Result, TaskScheduler.Default)
            : Task.FromResult(config.FirebaseAuthToken);
    public async Task FlushAsync()
    {
        if (Interlocked.Read(ref _retryAfterUtcTicks) > DateTimeOffset.UtcNow.UtcDateTime.Ticks) return;
        if (!await _sync.WaitAsync(0)) return;
        try
        {
            var events = await store.ReadBatchAsync(); if (events.Count == 0) return;
            if (config.SyncUrl.Contains("firestore.googleapis.com", StringComparison.OrdinalIgnoreCase))
            {
                await FlushToFirestoreRestAsync(events);
                return;
            }
            var sessionLabel = OperatingSystem.IsWindows()
                ? $"{Environment.MachineName}:{Process.GetCurrentProcess().SessionId}"
                : $"{Environment.MachineName}:macOS-console";
            var request = new EventBatchIngestRequest(config.UserId, Environment.MachineName, sessionLabel, events);
            using var message = new HttpRequestMessage(HttpMethod.Post, config.SyncUrl) { Content = JsonContent.Create(request, AgentJsonContext.Default.EventBatchIngestRequest) };
            if (!string.IsNullOrWhiteSpace(config.FirebaseAuthToken)) message.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", config.FirebaseAuthToken);
            using var response = await _http.SendAsync(message);
            if (!response.IsSuccessStatusCode) { ScheduleRetry(); Console.WriteLine($"Sync HTTP {(int)response.StatusCode}; se conserva la cola local."); return; }
            var result = await response.Content.ReadFromJsonAsync(AgentJsonContext.Default.EventBatchIngestResponse)
                ?? throw new JsonException("La respuesta de sincronización está vacía.");
            var accepted = result.AcceptedEventIds.ToHashSet(StringComparer.Ordinal);
            if (accepted.Count > 0) await store.DeleteAsync(accepted);
            if (result.RejectedEventIds.Count > 0) { ScheduleRetry(); Console.WriteLine($"Servidor rechazó {result.RejectedEventIds.Count} eventos; siguen en la cola para revisión/reintento."); }
            else { _failures=0; Interlocked.Exchange(ref _retryAfterUtcTicks,0); }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException or JsonException) { ScheduleRetry(); Console.WriteLine($"Sin conexión; cola local conservada ({ex.Message})."); }
        finally { _sync.Release(); }
    }
    private void ScheduleRetry() { var seconds=Math.Min(30,1 << Math.Min(_failures,5)); _failures++; Interlocked.Exchange(ref _retryAfterUtcTicks,DateTimeOffset.UtcNow.AddSeconds(seconds).UtcDateTime.Ticks); }

    private async Task FlushToFirestoreRestAsync(IReadOnlyList<ActivityEvent> events)
    {
        var baseDocs = config.SyncUrl.TrimEnd('/');
        var accepted = new List<string>(events.Count);
        var activeSamples = new List<ActivityEvent>();

        foreach (var ev in events)
        {
            var fields = new Dictionary<string, object>
            {
                ["eventId"] = new { stringValue = ev.EventId },
                ["userId"] = new { stringValue = config.UserId },
                ["rdpSessionId"] = new { stringValue = ev.RdpSessionId },
                ["machineName"] = new { stringValue = ev.MachineName },
                ["rdpSessionState"] = new { stringValue = ev.RdpSessionState.ToString().ToLowerInvariant() },
                ["eventType"] = new { stringValue = ev.EventType.ToString() },
                ["capturedAtUtc"] = new { stringValue = ev.CapturedAtUtc.ToString("O") },
                ["durationSeconds"] = new { integerValue = ev.DurationSeconds.ToString() },
                ["processName"] = ev.ProcessName is null ? (object)new { nullValue = (string?)null } : new { stringValue = ev.ProcessName },
                ["windowTitle"] = new { stringValue = ev.WindowTitle },
                ["filePath"] = ev.FilePath is null ? (object)new { nullValue = (string?)null } : new { stringValue = ev.FilePath },
                ["browserUrl"] = ev.BrowserUrl is null ? (object)new { nullValue = (string?)null } : new { stringValue = ev.BrowserUrl },
                ["idleSeconds"] = new { integerValue = ev.IdleSeconds.ToString() },
                ["isIdle"] = new { booleanValue = ev.IsIdle },
            };

            var token = await GetBearerTokenAsync();
            using var req = new HttpRequestMessage(HttpMethod.Patch, $"{baseDocs}/activityEvents/{Uri.EscapeDataString(ev.EventId)}")
            {
                Content = new StringContent(JsonSerializer.Serialize(new { fields }), Encoding.UTF8, "application/json"),
            };
            if (!string.IsNullOrWhiteSpace(token))
            {
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            }
            var res = await _http.SendAsync(req);
            if (res.StatusCode == System.Net.HttpStatusCode.Unauthorized && authSession is not null)
            {
                res.Dispose();
                token = await GetBearerTokenAsync(forceRefresh: true);
                using var retryReq = new HttpRequestMessage(HttpMethod.Patch, $"{baseDocs}/activityEvents/{Uri.EscapeDataString(ev.EventId)}")
                {
                    Content = new StringContent(JsonSerializer.Serialize(new { fields }), Encoding.UTF8, "application/json"),
                };
                if (!string.IsNullOrWhiteSpace(token))
                {
                    retryReq.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
                }
                res = await _http.SendAsync(retryReq);
            }
            using (res)
            {
                if (!res.IsSuccessStatusCode)
                {
                    ScheduleRetry();
                    Console.WriteLine($"Firestore REST HTTP {(int)res.StatusCode}; se conserva la cola local.");
                    break;
                }
            }
            accepted.Add(ev.EventId);
            if (ev.EventType == ActivityEventType.ActivitySample && !ev.IsIdle && ev.DurationSeconds > 0)
            {
                activeSamples.Add(ev);
            }
        }

        if (activeSamples.Count > 0)
        {
            var dateKey = activeSamples[0].CapturedAtUtc.ToLocalTime().ToString("yyyy-MM-dd");
            var blockId = $"{config.UserId}_{dateKey}_unclassified_unclassified";
            var batchSeconds = activeSamples.Sum(s => s.DurationSeconds);
            var batchTools = activeSamples.Select(s => s.ProcessName).Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var firstActivityIso = activeSamples[0].CapturedAtUtc.ToString("O");
            var lastActivityIso = activeSamples[^1].CapturedAtUtc.ToString("O");
            var nowIso = DateTimeOffset.UtcNow.ToString("O");

            var blockToken = await GetBearerTokenAsync();
            var blockUrl = $"{baseDocs}/dailyBlocks/{Uri.EscapeDataString(blockId)}";
            long existingTotal = 0;
            long existingAuto = 0;

            using (var getReq = new HttpRequestMessage(HttpMethod.Get, blockUrl))
            {
                if (!string.IsNullOrWhiteSpace(blockToken))
                    getReq.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", blockToken);
                using var getRes = await _http.SendAsync(getReq);
                if (getRes.IsSuccessStatusCode)
                {
                    using var doc = JsonDocument.Parse(await getRes.Content.ReadAsStringAsync());
                    if (doc.RootElement.TryGetProperty("fields", out var f))
                    {
                        if (f.TryGetProperty("totalSeconds", out var ts) && ts.TryGetProperty("integerValue", out var tsv) && long.TryParse(tsv.GetString(), out var tVal))
                            existingTotal = tVal;
                        if (f.TryGetProperty("automaticSeconds", out var aus) && aus.TryGetProperty("integerValue", out var ausv) && long.TryParse(ausv.GetString(), out var aVal))
                            existingAuto = aVal;
                        if (f.TryGetProperty("firstActivityAtUtc", out var fa) && fa.TryGetProperty("stringValue", out var fav) && !string.IsNullOrWhiteSpace(fav.GetString()))
                            firstActivityIso = fav.GetString()!;
                        if (f.TryGetProperty("toolsUsed", out var tu) && tu.TryGetProperty("arrayValue", out var au) && au.TryGetProperty("values", out var vals))
                        {
                            foreach (var item in vals.EnumerateArray())
                            {
                                if (item.TryGetProperty("stringValue", out var sv) && !string.IsNullOrWhiteSpace(sv.GetString()))
                                    batchTools.Add(sv.GetString()!);
                            }
                        }
                    }
                }
            }

            var totalSeconds = existingTotal + batchSeconds;
            var automaticSeconds = existingAuto + batchSeconds;
            var tools = batchTools.Select(p => new { stringValue = p }).ToArray();

            var blockFields = new Dictionary<string, object>
            {
                ["id"] = new { stringValue = blockId },
                ["userId"] = new { stringValue = config.UserId },
                ["dateKey"] = new { stringValue = dateKey },
                ["clientId"] = new { nullValue = (string?)null },
                ["clientName"] = new { stringValue = "Sin clasificar" },
                ["processId"] = new { nullValue = (string?)null },
                ["processName"] = new { stringValue = "Sin clasificar" },
                ["classificationMethod"] = new { stringValue = "unclassified" },
                ["classificationConfidence"] = new { doubleValue = 0.0 },
                ["origin"] = new { stringValue = "automatic" },
                ["status"] = new { stringValue = "pending" },
                ["totalSeconds"] = new { integerValue = totalSeconds.ToString() },
                ["automaticSeconds"] = new { integerValue = automaticSeconds.ToString() },
                ["manualAdjustmentSeconds"] = new { integerValue = "0" },
                ["toolsUsed"] = new { arrayValue = new { values = tools } },
                ["firstActivityAtUtc"] = new { stringValue = firstActivityIso },
                ["lastActivityAtUtc"] = new { stringValue = lastActivityIso },
                ["updatedAtUtc"] = new { stringValue = nowIso },
            };

            using var blockReq = new HttpRequestMessage(HttpMethod.Patch, blockUrl)
            {
                Content = new StringContent(JsonSerializer.Serialize(new { fields = blockFields }), Encoding.UTF8, "application/json"),
            };
            if (!string.IsNullOrWhiteSpace(blockToken))
            {
                blockReq.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", blockToken);
            }
            await _http.SendAsync(blockReq);
        }

        if (accepted.Count > 0)
        {
            await store.DeleteAsync(accepted);
            _failures = 0;
            Interlocked.Exchange(ref _retryAfterUtcTicks, 0);
        }
    }

    public async Task<bool?> GetRemotePauseAsync()
    {
        if (string.IsNullOrWhiteSpace(config.FirebaseAuthToken)) return null;
        if (Interlocked.Read(ref _controlPollAfterUtcTicks) > DateTimeOffset.UtcNow.UtcDateTime.Ticks)
            return _remotePaused is int cached ? cached == 1 : null;
        if (!await _controlPoll.WaitAsync(0)) return _remotePaused is int pending ? pending == 1 : null;
        try
        {
            var controlUrl = config.SyncUrl.Replace("/ingestActivityEvents", "/getAgentControl", StringComparison.OrdinalIgnoreCase);
            if (controlUrl == config.SyncUrl) return null;
            using var request = new HttpRequestMessage(HttpMethod.Post, controlUrl) { Content = new StringContent("{\"data\":{}}", Encoding.UTF8, "application/json") };
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", config.FirebaseAuthToken);
            using var response = await _controlHttp.SendAsync(request);
            if (!response.IsSuccessStatusCode)
            {
                Interlocked.Exchange(ref _controlPollAfterUtcTicks, DateTimeOffset.UtcNow.AddSeconds(5).UtcDateTime.Ticks);
                return _remotePaused is int previous ? previous == 1 : null;
            }
            using var document = System.Text.Json.JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            if (!document.RootElement.TryGetProperty("result", out var result) ||
                !result.TryGetProperty("paused", out var paused) ||
                (paused.ValueKind != System.Text.Json.JsonValueKind.True && paused.ValueKind != System.Text.Json.JsonValueKind.False)) return null;
            _remotePaused = paused.GetBoolean() ? 1 : 0;
            Interlocked.Exchange(ref _controlPollAfterUtcTicks, DateTimeOffset.UtcNow.AddSeconds(5).UtcDateTime.Ticks);
            return _remotePaused == 1;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException or System.Text.Json.JsonException)
        {
            Interlocked.Exchange(ref _controlPollAfterUtcTicks, DateTimeOffset.UtcNow.AddSeconds(5).UtcDateTime.Ticks);
            return _remotePaused is int previous ? previous == 1 : null;
        }
        finally { _controlPoll.Release(); }
    }
}

internal interface IActivityCapture : IDisposable
{
    string SessionId { get; }
    void Run();
    void Stop();
}

internal sealed class ActivityCapture : IActivityCapture
{
    private const uint EventSystemForeground = 0x0003;
    private const int WmSessionChange = 0x02B1, WmQuit = 0x0012;
    private const int WtsSessionLock = 0x7, WtsSessionUnlock = 0x8, WtsRemoteDisconnect = 0x4, WtsRemoteConnect = 0x3;
    private const uint WineventOutOfContext = 0;
    private readonly OutboxStore _store; private readonly Uploader _uploader; private readonly AgentConfig _config; private readonly BrowserUrlReader _urlReader;
    private readonly Thread _messageThread; private readonly Timer _timer; private readonly WinEventDelegate _callback;
    private readonly object _stateLock = new(); private readonly List<ActivityEvent> _ram = new();
    private volatile bool _running = true; private IntPtr _hook; private ActivityEvent? _current;
    private DateTimeOffset _lastSample, _lastDiskFlush, _idleStarted, _pausedAt, _remotePausedAt; private bool _idle, _paused, _remotePaused, _showingPopup; private RdpSessionState _session = RdpSessionState.Active;
    private uint _messageThreadId;
    private readonly string _sessionId = $"{Environment.MachineName}:{Process.GetCurrentProcess().SessionId}";
    public string SessionId => _sessionId;
    public ActivityCapture(OutboxStore store, Uploader uploader, AgentConfig config, BrowserUrlReader urlReader)
    {
        _store=store; _uploader=uploader; _config=config; _urlReader=urlReader; _callback=OnForeground;
        _messageThread=new Thread(MessageLoop){IsBackground=true,Name="ProTime native events"}; _messageThread.SetApartmentState(ApartmentState.STA); _messageThread.Start();
        _lastDiskFlush=DateTimeOffset.UtcNow; _timer=new Timer(OnTimer,null,1000,1000);
    }
    public void Run() { while (_running) Thread.Sleep(200); }
    public void Stop()
    {
        if (!_running) return; _running=false; _timer.Dispose();
        if (_messageThread.IsAlive && _messageThreadId != 0) PostThreadMessage(_messageThreadId,WmQuit,IntPtr.Zero,IntPtr.Zero);
        if (_messageThread.IsAlive && Thread.CurrentThread != _messageThread) _messageThread.Join(TimeSpan.FromSeconds(5));
        FinalizeCurrent(); FlushRamAsync().GetAwaiter().GetResult();
    }
    private void MessageLoop()
    {
        _ = PeekMessage(out _,IntPtr.Zero,0,0,0);
        _messageThreadId=GetCurrentThreadId();
        _hook=SetWinEventHook(EventSystemForeground,EventSystemForeground,IntPtr.Zero,_callback,0,0,WineventOutOfContext);
        var window=new SessionWindow(OnSessionChange);
        CaptureForegroundNow();
        while (_running && GetMessage(out var msg,IntPtr.Zero,0,0)>0) { TranslateMessage(ref msg); DispatchMessage(ref msg); }
        window.Dispose(); if (_hook!=IntPtr.Zero) UnhookWinEvent(_hook);
    }
    private void OnForeground(IntPtr hook,uint evt,IntPtr hwnd,int objectId,int childId,uint threadId,uint eventTime)
    {
        if(hwnd==IntPtr.Zero) return;
        try
        {
            var title=new StringBuilder(1024); GetWindowText(hwnd,title,title.Capacity); GetWindowThreadProcessId(hwnd,out var pid);
            if(pid==0)return; using var p=Process.GetProcessById((int)pid); var path=new StringBuilder(4096); var size=path.Capacity;
            if(!QueryFullProcessImageName(p.Handle,0,path,ref size))return;
            var process=Path.GetFileName(path.ToString()); var metadata=_urlReader.Read(hwnd,process); var url=metadata.BrowserUrl; var now=DateTimeOffset.UtcNow;
            lock(_stateLock)
            {
                if(_paused||_remotePaused||_idle||_showingPopup)return;
                if(_current is { } c && c.ProcessName==process && c.WindowTitle==title.ToString() && c.BrowserUrl==url && c.FilePath==metadata.FilePath)return;
                var changed=_current is not null;
                FinalizeCurrentLocked(now); _current=NewEvent(ActivityEventType.ActivitySample,now,process,title.ToString(),url,0,false,0,metadata.FilePath); _lastSample=now;
                if(changed){FlushRamAsync().GetAwaiter().GetResult(); _lastDiskFlush=now; _= _uploader.FlushAsync();}
            }
        }
        catch(Exception ex) { Console.Error.WriteLine($"No se pudo leer la ventana activa: {ex.Message}"); }
    }
    private async void OnTimer(object? state)
    {
        try { await TickAsync(); }
        catch(Exception ex) { Console.Error.WriteLine($"Error en el ciclo de captura: {ex.Message}"); }
    }
    private async Task TickAsync()
    {
        var flush=false; var resumed=false; var resumedIdleSeconds=0; var now=DateTimeOffset.UtcNow;
        var remotePause = await _uploader.GetRemotePauseAsync();
        if (remotePause.HasValue && remotePause.Value != _remotePaused) await ApplyRemotePauseAsync(remotePause.Value, now);
        if(!TryGetLastInputInfo(out var info))return;
        var idleSeconds=(int)Math.Min(int.MaxValue,unchecked((uint)Environment.TickCount-info.LastInputTick)/1000);
        lock(_stateLock)
        {
            if(_paused||_remotePaused||_showingPopup)return;
            if(!_idle && idleSeconds>=_config.IdleThresholdSeconds)
            {
                var activeCutoff = now.AddSeconds(-idleSeconds);
                FinalizeCurrentLocked(activeCutoff); _idle=true; _idleStarted=activeCutoff;
                _ram.Add(NewEvent(ActivityEventType.IdleStarted,now,null,"",null,0,true,idleSeconds)); flush=true;
            }
            else if(_idle && idleSeconds<2)
            {
                _idle=false; resumed=true; var duration=(int)Math.Max(0,(now-_idleStarted).TotalSeconds); resumedIdleSeconds=duration;
                _ram.Add(NewEvent(ActivityEventType.IdleResumed,now,null,"",null,duration,false,0)); flush=true;
            }
            if(!_idle && _current is { } c && (now-_lastSample).TotalSeconds>=_config.SamplingIntervalSeconds)
            {
                var elapsed=Math.Max(0,(int)(now-_lastSample).TotalSeconds);
                _current=c with { DurationSeconds=c.DurationSeconds+elapsed,IdleSeconds=idleSeconds }; _lastSample=now;
            }
            if(!flush && _current is { DurationSeconds: > 0 } && (now-_lastDiskFlush).TotalSeconds>=10)
            {
                _ram.Add(_current with { CapturedAtUtc=now });
                _current=_current with { EventId=Guid.NewGuid().ToString("N"),CapturedAtUtc=now,DurationSeconds=0 };
                _lastSample=now;
                flush=true;
            }
            if(_ram.Count>0 && (flush || (now-_lastDiskFlush).TotalSeconds>=60)) flush=true;
        }
        if(flush){await FlushRamAsync();_lastDiskFlush=now;}
        await _uploader.FlushAsync();
        if(resumed)ShowReturnPopup(resumedIdleSeconds,"inactividad");
    }
    private async Task ApplyRemotePauseAsync(bool paused, DateTimeOffset now)
    {
        var elapsed = 0;
        lock (_stateLock)
        {
            if (_remotePaused == paused) return;
            if (paused) { FinalizeCurrentLocked(now); _remotePausedAt = now; }
            else elapsed = (int)Math.Clamp((now - _remotePausedAt).TotalSeconds, 0, int.MaxValue);
            _remotePaused = paused;
        }
        await FlushRamAsync();
        _lastDiskFlush = now;
        await _uploader.FlushAsync();
        if (!paused && !_paused && !_idle) ShowReturnPopup(elapsed, "pausa de WhatsApp");
    }
    private void OnSessionChange(int reason)
    {
        var now=DateTimeOffset.UtcNow; var resumed=false; var pausedSeconds=0; lock(_stateLock)
        {
            switch(reason)
            {
                case WtsSessionLock: case WtsRemoteDisconnect:
                    FinalizeCurrentLocked(now); _paused=true; _pausedAt=now; _session=reason==WtsSessionLock?RdpSessionState.Locked:RdpSessionState.Disconnected;
                    _ram.Add(NewEvent(reason==WtsSessionLock?ActivityEventType.SessionLocked:ActivityEventType.SessionDisconnected,now,null,"",null,0,false,0)); break;
                case WtsSessionUnlock: case WtsRemoteConnect:
                    pausedSeconds=_paused?(int)Math.Clamp((now-_pausedAt).TotalSeconds,0,int.MaxValue):0;
                    _paused=false; _idle=false; _session=RdpSessionState.Active; resumed=true;
                    _ram.Add(NewEvent(reason==WtsSessionUnlock?ActivityEventType.SessionUnlocked:ActivityEventType.SessionReconnected,now,null,"",null,0,false,0)); break;
                default:return;
            }
        }
        try { FlushRamAsync().GetAwaiter().GetResult(); _= _uploader.FlushAsync(); if(resumed){if(pausedSeconds>0)ShowReturnPopup(pausedSeconds,"bloqueo o desconexión RDP");else CaptureForegroundNow();} }
        catch(Exception ex) { Console.Error.WriteLine($"No se pudo guardar el cambio de sesión: {ex.Message}"); }
    }
    private ActivityEvent NewEvent(ActivityEventType type,DateTimeOffset at,string? process,string title,string? url,int duration,bool isIdle,int idleSeconds,string? filePath=null) =>
        new(Guid.NewGuid().ToString("N"),_config.UserId,_sessionId,Environment.MachineName,_session,type,at,duration,process,title,filePath,url,url is null?null:title,idleSeconds,isIdle);
    private void FinalizeCurrent() { lock(_stateLock) FinalizeCurrentLocked(DateTimeOffset.UtcNow); }
    private void CaptureForegroundNow() => OnForeground(IntPtr.Zero,EventSystemForeground,GetForegroundWindow(),0,0,0,0);
    private void ShowReturnPopup(int elapsedSeconds,string reason)
    {
        var minutes=Math.Max(1,(int)Math.Round(elapsedSeconds/60d));
        lock(_stateLock)_showingPopup=true;
        try { MessageBox(IntPtr.Zero,$"Regresaste después de {minutes} min de {reason}. Cierra este aviso para continuar.","Pro Time",0x40); }
        finally { lock(_stateLock)_showingPopup=false; }
        CaptureForegroundNow();
    }
    private void FinalizeCurrentLocked(DateTimeOffset now)
    {
        if(_current is not { } c)return; var elapsed=Math.Max(0,(int)(now-_lastSample).TotalSeconds);
        var total=c.DurationSeconds+elapsed;
        if(total>0)_ram.Add(c with { CapturedAtUtc=now,DurationSeconds=total }); _current=null;
    }
    private async Task FlushRamAsync()
    {
        ActivityEvent[] batch; lock(_stateLock){if(_ram.Count==0)return;batch=_ram.ToArray();_ram.Clear();}
        try{await _store.EnqueueAsync(batch);}catch{lock(_stateLock)_ram.InsertRange(0,batch);throw;}
    }
    public void Dispose() { Stop(); _urlReader.Dispose(); }

    [StructLayout(LayoutKind.Sequential)] private struct LastInputInfo { public uint Size; public uint LastInputTick; }
    [StructLayout(LayoutKind.Sequential)] private struct NativeMessage { public IntPtr Hwnd; public uint Message; public IntPtr WParam,LParam; public uint Time; public int X,Y; }
    private delegate void WinEventDelegate(IntPtr hook,uint evt,IntPtr hwnd,int objectId,int childId,uint threadId,uint eventTime);
    private delegate IntPtr WindowProc(IntPtr hwnd,uint msg,IntPtr wParam,IntPtr lParam);
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] private struct WindowClass { public uint Style; public WindowProc Proc; public int ClassExtra,WindowExtra; public IntPtr Instance,Icon,Cursor,Background; public string? MenuName; public string ClassName; }
    private sealed class SessionWindow : IDisposable
    {
        private readonly WindowProc _proc; private readonly IntPtr _hwnd; private readonly Action<int> _handler; private readonly string _className="ProTimeSessionListener";
        public SessionWindow(Action<int> handler)
        {
            _handler=handler;_proc=WndProc;var wc=new WindowClass{Proc=_proc,ClassName=_className,Instance=GetModuleHandle(null)};RegisterClass(ref wc);
            _hwnd=CreateWindowEx(0,_className,"",0,0,0,0,0,new IntPtr(-3),IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
            if(_hwnd==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
            if(!WTSRegisterSessionNotification(_hwnd,0))throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        private IntPtr WndProc(IntPtr hwnd,uint msg,IntPtr wp,IntPtr lp){if(msg==WmSessionChange)_handler(wp.ToInt32());return DefWindowProc(hwnd,msg,wp,lp);}
        public void Dispose(){WTSUnRegisterSessionNotification(_hwnd);DestroyWindow(_hwnd);GC.KeepAlive(_proc);}
    }
    [DllImport("user32.dll",SetLastError=true)] private static extern IntPtr SetWinEventHook(uint min,uint max,IntPtr module,WinEventDelegate callback,uint process,uint thread,uint flags);
    [DllImport("user32.dll")] private static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd,StringBuilder text,int max);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",EntryPoint="MessageBoxW",CharSet=CharSet.Unicode)] private static extern int MessageBox(IntPtr hwnd,string text,string caption,uint type);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern bool QueryFullProcessImageName(IntPtr process,int flags,StringBuilder name,ref int size);
    [DllImport("user32.dll")] private static extern bool GetLastInputInfo(ref LastInputInfo info);
    private static bool TryGetLastInputInfo(out LastInputInfo info){info=new LastInputInfo{Size=(uint)Marshal.SizeOf<LastInputInfo>()};return GetLastInputInfo(ref info);}
    [DllImport("user32.dll")] private static extern int GetMessage(out NativeMessage msg,IntPtr hwnd,uint min,uint max);
    [DllImport("user32.dll")] private static extern bool PeekMessage(out NativeMessage msg,IntPtr hwnd,uint min,uint max,uint remove);
    [DllImport("user32.dll")] private static extern bool PostThreadMessage(uint threadId,uint msg,IntPtr wp,IntPtr lp);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern bool TranslateMessage(ref NativeMessage msg);
    [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref NativeMessage msg);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern ushort RegisterClass(ref WindowClass wc);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern IntPtr GetModuleHandle(string? moduleName);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern IntPtr CreateWindowEx(uint ex,string cls,string title,uint style,int x,int y,int width,int height,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
    [DllImport("user32.dll")] private static extern IntPtr DefWindowProc(IntPtr hwnd,uint msg,IntPtr wp,IntPtr lp);
    [DllImport("user32.dll")] private static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("wtsapi32.dll",SetLastError=true)] private static extern bool WTSRegisterSessionNotification(IntPtr hwnd,uint flags);
    [DllImport("wtsapi32.dll")] private static extern bool WTSUnRegisterSessionNotification(IntPtr hwnd);
}
