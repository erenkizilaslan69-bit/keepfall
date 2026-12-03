using System.Text.RegularExpressions;
using Microsoft.AspNetCore.StaticFiles;

namespace Keepfall.Server;

/// <summary>
/// How the browser (and the desktop shell's Electron) may keep the client's files: Vite's own files (/assets/name-HASH.ext, top level only) have the
/// content's hash in their names, so they never change and are kept for a year; the art copied from client/public/assets/** keeps its plain names; everything else (index.html, the loading screen, /art, /audio …) keeps its name across versions and must be
/// asked again every time ("no-cache": the browser keeps it but checks the ETag first, a 304 when nothing changed). Without this the browser guessed a
/// lifetime from Last-Modified and an update showed the old index.html (the old interface) until the cache was emptied.
/// </summary>
public static partial class ClientCache
{
    [GeneratedRegex(@"^/assets/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$")]
    private static partial Regex Hashed();

    public static bool IsHashed(string path) => Hashed().IsMatch(path);

    public static void Apply(StaticFileResponseContext ctx)
    {
        var path = ctx.Context.Request.Path.Value ?? "";
        ctx.Context.Response.Headers.CacheControl = IsHashed(path) ? "public, max-age=31536000, immutable" : "no-cache";
    }
}
