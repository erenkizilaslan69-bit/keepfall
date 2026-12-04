using System.Text.Json;
using Keepfall.Core;
using Keepfall.Core.Combat;
using Keepfall.Core.Units;

namespace Keepfall.BattleSim;

/// <summary>
/// The battles tools/battle-check.mjs replays in the real client: each scenario simulated by the game's own simulator, written as the record the
/// server sends (soldiers, hits, deaths, advances, heals). Every unit type defends a gate and fights on the road; a three-sided siege (the second
/// besieger joins during the fight); an empty castle that falls; a castle whose defenders lose; and the reported case, Kalkanlı 4 + Süvari 3 at home.
/// </summary>
public static class BattleRecordExport
{
    private sealed record Scenario(string Name, string Kind, List<ArmySetup> Setups, int? JoinTick);

    public static void Write(GameRules rules, string path, int seed)
    {
        ArmySetup Army(string name, string spec)
        {
            var a = new ArmySetup(name);
            foreach (var part in spec.Split(',', StringSplitOptions.RemoveEmptyEntries))
            {
                var bits = part.Split(':');
                var unit = rules.FindUnit(bits[0]) ?? throw new FormatException(bits[0]);
                a.Add(unit, int.Parse(bits[1]));
                if (bits.Length > 2) a.PlaceIn(unit, Enum.Parse<Row>(bits[2], true));
            }
            return a;
        }
        ArmySetup Defender(string spec) { var d = Army("Savunan", spec); d.RangedDamageFactor = 1 + rules.Walls.ArcherDefenseBonus; d.SpreadFire = true; return d; }
        ArmySetup Attacker(string spec) { var a = Army("Saldıran", spec); a.FoeOrder = [1]; return a; }

        var list = new List<Scenario>
        {
            new("savunma-kalkanli4-suvari3", "siege", [Attacker("kilicli:6,okcu:4,mizrakci:3"), Defender("kalkanli:4,suvari:3")], null),
        };
        var ids = rules.Units.Select(u => u.Id).ToList();
        foreach (var id in ids)
        {
            string partner = id == "kalkanli" ? "kilicli" : "kalkanli";
            list.Add(new($"kapi-savunma-{id}", "siege", [Attacker("kilicli:5,okcu:4,mancinik:2,kesis:1"), Defender($"{partner}:4,{id}:5")], null));
            list.Add(new($"kapi-saldiri-{id}", "siege", [Attacker($"{partner}:4,{id}:6"), Defender("mizrakci:4,okcu:4,kesis:2")], null));
            list.Add(new($"yol-{id}", "field", [Army("A", $"{id}:6,{partner}:3,okcu:2"), Army("B", "kilicli:5,okcu:3,suvari:3,kesis:1")], null));
        }
        list.Add(new("uclu-kusatma", "siege", [Attacker("kilicli:6,suvari:3,okcu:3"), Defender("kalkanli:5,okcu:4,mancinik:1"), Attacker("mizrakci:5,kesis:2,mancinik:2")], 25));
        list.Add(new("kale-dususu-bos", "siege", [Attacker("suvari:3,kilicli:4"), new ArmySetup("Savunan")], null));
        list.Add(new("kale-dususu-yenilen", "siege", [Attacker("kilicli:10,mizrakci:6,okcu:6,mancinik:2"), Defender("okcu:3,kesis:1,suvari:2")], null));
        list.Add(new("savunan-arka-sira-suvari", "siege", [Attacker("okcu:6,mancinik:2,kalkanli:4"), Defender("kalkanli:3,mizrakci:3,suvari:4:fourth")], null));

        var sim = new BattleSimulator(rules);
        var output = new List<object>();
        foreach (var sc in list)
        {
            var first = sc.Setups.Take(2).ToList();
            var events = sc.Setups.Count > 2 ? new List<SimEvent> { new JoinEvent(sc.JoinTick ?? 0, sc.Setups[2]) } : null;
            var m = sim.SimulateMulti(first, new Random(seed), events, recordBattle: true);
            var r = m.Record!;
            int? winner = sc.Setups[1].TotalCount == 0 ? 0 : m.WinnerSide;
            output.Add(new
            {
                name = sc.Name, kind = sc.Kind, tickSeconds = r.TickSeconds, ticks = r.Ticks,
                fightSeconds = Math.Max(rules.War.MinBattleSeconds, m.DurationSeconds / rules.War.BattlePlayback), playback = rules.War.BattlePlayback,
                winner = winner switch { null => "draw", 1 when sc.Kind == "siege" => "defender", 0 => "attacker", _ => sc.Kind == "siege" ? "attacker" : "defender" },
                sides = Enumerable.Range(0, sc.Setups.Count).Select(side => new
                {
                    attacker = side != 1,
                    soldiers = r.Soldiers.Where(s => s.Side == side).Select(s => new { unitId = s.Type.Id, row = s.Row.ToString().ToLowerInvariant() }).ToList(),
                }).ToList(),
                hits = r.Hits, deaths = r.Deaths, advances = r.Advances, heals = r.Heals,
            });
        }
        File.WriteAllText(path, JsonSerializer.Serialize(output));
        Console.WriteLine($"{output.Count} senaryo → {path}");
    }
}
