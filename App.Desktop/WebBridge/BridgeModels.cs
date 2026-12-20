using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace App.Desktop.WebBridge;

public sealed class BridgeRequest
{
    [JsonPropertyName("id")]
    public string? Id { get; set; }

    [JsonPropertyName("cmd")]
    public string? Cmd { get; set; }

    [JsonPropertyName("args")]
    public JsonObject? Args { get; set; }
}

public sealed class BridgeResponse
{
    [JsonPropertyName("id")]
    public string? Id { get; set; }

    [JsonPropertyName("success")]
    public bool Success { get; set; }

    [JsonPropertyName("data")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public JsonNode? Data { get; set; }

    [JsonPropertyName("path")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Path { get; set; }

    [JsonPropertyName("error")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Error { get; set; }

    public static BridgeResponse Ok(string? id, JsonNode? data = null, string? path = null) =>
        new()
        {
            Id = id,
            Success = true,
            Data = data,
            Path = path,
        };

    public static BridgeResponse Fail(string? id, string error) =>
        new()
        {
            Id = id,
            Success = false,
            Error = error,
        };
}
