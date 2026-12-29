// XML -> game file, with the user's own CodeWalker.Core.dll (not shipped here).  ymapconv ymap|ymf in.xml out
using System; using System.IO; using System.Xml; using CodeWalker.GameFiles;
var doc = new XmlDocument(); doc.Load(args[1]); var dir = Path.GetDirectoryName(Path.GetFullPath(args[1]));
var data = XmlMeta.GetData(doc, args[0] == "ymf" ? MetaFormat.PSO : MetaFormat.RSC, dir);
if (data == null || data.Length == 0) { Console.Error.WriteLine("conversion failed: " + args[1]); return 1; }
File.WriteAllBytes(args[2], data);
if (args[0] == "ymap") { var y = new YmapFile(); RpfFile.LoadResourceFile(y, data, 2); Console.WriteLine($"interiors in ymap: {y.MloEntities?.Length ?? 0}"); return y.MloEntities?.Length == 1 ? 0 : 1; }
return 0;
