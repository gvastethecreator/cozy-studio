using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

public class VisualFixtureStub {
  const char QuoteChar = '"';
  const char Backslash = '\\';

  static string Quote(string value) {
    if (value.Length == 0) return new string(QuoteChar, 2);
    if (value.IndexOfAny(new char[] { ' ', '\t', QuoteChar }) < 0) return value;
    var builder = new System.Text.StringBuilder();
    builder.Append(QuoteChar);
    int slashes = 0;
    foreach (char character in value) {
      if (character == Backslash) { slashes++; continue; }
      if (character == QuoteChar) {
        builder.Append(Backslash, slashes * 2 + 1);
        builder.Append(QuoteChar);
        slashes = 0;
        continue;
      }
      if (slashes > 0) { builder.Append(Backslash, slashes); slashes = 0; }
      builder.Append(character);
    }
    if (slashes > 0) builder.Append(Backslash, slashes * 2);
    builder.Append(QuoteChar);
    return builder.ToString();
  }

  static void Pump(Stream source, Stream target) {
    try {
      var buffer = new byte[8192];
      int read;
      while ((read = source.Read(buffer, 0, buffer.Length)) > 0) {
        target.Write(buffer, 0, read);
        target.Flush();
      }
    } catch { }
  }

  public static int Main(string[] args) {
    var executable = Process.GetCurrentProcess().MainModule.FileName;
    var directory = Path.GetDirectoryName(executable);
    var name = Path.GetFileNameWithoutExtension(executable);
    var node = File.ReadAllText(Path.Combine(directory, name + ".nodepath")).Trim();
    var script = Path.Combine(directory, name + ".cjs");
    var start = new ProcessStartInfo();
    start.FileName = node;
    var arguments = Quote(script);
    foreach (var arg in args) arguments += " " + Quote(arg);
    start.Arguments = arguments;
    start.UseShellExecute = false;
    start.RedirectStandardInput = true;
    start.RedirectStandardOutput = true;
    start.RedirectStandardError = true;
    start.CreateNoWindow = true;
    var child = Process.Start(start);
    var stdout = new Thread(() => Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput()));
    var stderr = new Thread(() => Pump(child.StandardError.BaseStream, Console.OpenStandardError()));
    var stdin = new Thread(() => {
      try {
        Pump(Console.OpenStandardInput(), child.StandardInput.BaseStream);
        child.StandardInput.Close();
      } catch { }
    });
    stdout.IsBackground = true;
    stderr.IsBackground = true;
    stdin.IsBackground = true;
    stdout.Start();
    stderr.Start();
    stdin.Start();
    child.WaitForExit();
    stdout.Join();
    stderr.Join();
    return child.ExitCode;
  }
}
