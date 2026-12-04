using Keepfall.Core.Combat;
using Keepfall.Core.Config;
using Keepfall.Core.Units;
using Xunit.Abstractions;

namespace Keepfall.Core.Tests;

/// <summary>
/// Every soldier that can hurt somebody does so while it may: no fighter stands idle in the line (a reserve behind the active melee rows waits by rule).
/// Random armies of the seven units, with chosen rows like a castle's defence, two and three sides.
/// </summary>
public class BattleIdleTests(ITestOutputHelper output)
{
    private static readonly GameRules Rules = BalanceConfigLoader.LoadFromFile(
        BalanceConfigLoader.FindDefaultPath(AppContext.BaseDirectory)
        ?? throw new InvalidOperationException("config/balance.json bulunamadı."));

    /// <summary>The longest a soldier may stand in the fight without a blow (seconds): a few attack intervals.</summary>
    private const double MaxIdleSeconds = 6;

    private static ArmySetup RandomArmy(Random rng, string name, bool rows)
    {
        var setup = new ArmySetup(name);
        var types = Rules.Units.OrderBy(_ => rng.Next()).Take(rng.Next(1, 5)).ToList();
        foreach (var t in types) setup.Add(t, rng.Next(1, 9));
        if (rows) foreach (var t in types) if (rng.Next(2) == 0) setup.PlaceIn(t, (Row)rng.Next(4));
        if (rng.Next(3) == 0) setup.Targeting = TargetPriority.Prefer(Rules.Units[rng.Next(Rules.Units.Count)]);
        return setup;
    }

    /// <summary>Idle stretches: (soldier, from, seconds) where a fighter that may strike (front rows, alive, the approach over) went without a blow.</summary>
    public static List<(RecordedSoldier Soldier, double From, double Seconds)> IdleFighters(BattleRecord rec, GameRules rules, double limit)
    {
        double dt = rec.TickSeconds;
        var died = new Dictionary<int, int>();
        for (int i = 0; i < rec.Deaths.Count; i += 2) died[rec.Deaths[i + 1]] = rec.Deaths[i];
        var hitsBy = new Dictionary<int, List<int>>();
        for (int i = 0; i < rec.Hits.Count; i += 3) (hitsBy.TryGetValue(rec.Hits[i + 1], out var l) ? l : hitsBy[rec.Hits[i + 1]] = []).Add(rec.Hits[i]);
        for (int i = 0; i < rec.Heals.Count; i += 3) (hitsBy.TryGetValue(rec.Heals[i + 1], out var l) ? l : hitsBy[rec.Heals[i + 1]] = []).Add(rec.Heals[i]);
        // the first tick each side has a soldier (a side that joins later)
        var joined = new Dictionary<int, int>();
        var found = new List<(RecordedSoldier, double, double)>();
        int ticks = rec.Ticks;
        bool AliveAt(int idx, int tick) => !died.TryGetValue(idx, out var d) || d >= tick;
        // whether a melee soldier is within the active rows at a tick: its row is among the first N rows of its side that still have someone alive
        bool Active(RecordedSoldier s, int tick)
        {
            if (s.Type.Range != AttackRange.Melee) return true;
            var rows = rec.Soldiers.Where(o => o.Side == s.Side && AliveAt(o.Index, tick)).Select(o => o.Row).Distinct().OrderBy(r => r).Take(rules.Combat.MeleeActiveRows);
            return rows.Contains(s.Row);
        }
        // the battle as a whole: sides that still have someone standing
        bool Fighting(int tick) => rec.Soldiers.Where(o => AliveAt(o.Index, tick)).Select(o => o.Side).Distinct().Count() > 1;
        foreach (var s in rec.Soldiers)
        {
            if (!s.Type.Hurts && s.Type.Heal <= 0) continue;
            if (s.Type.Heal > 0) continue; // a healer only works when somebody is wounded and it has budget left
            int start = (int)Math.Ceiling((rules.Combat.ApproachTime + s.Type.AttackInterval) / dt);
            int end = died.TryGetValue(s.Index, out var d) ? d : ticks;
            var times = hitsBy.TryGetValue(s.Index, out var l) ? l : [];
            int last = start, worstFrom = start, worst = 0;
            for (int t = start; t <= end; t++)
            {
                bool may = t < end && Active(s, t) && Fighting(t);
                bool struck = times.Contains(t);
                if (!may || struck) { last = t; continue; }
                if (t - last > worst) { worst = t - last; worstFrom = last; }
            }
            if (worst * dt > limit) found.Add((s, worstFrom * dt, worst * dt));
        }
        return found;
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    public void No_fighter_stands_idle(int sides)
    {
        var sim = new BattleSimulator(Rules);
        var rng = new Random(4242 + sides);
        var problems = new List<string>();
        for (int k = 0; k < 400; k++)
        {
            var setups = Enumerable.Range(0, sides).Select(i => RandomArmy(rng, $"S{i}", true)).ToList();
            if (sides == 3) { setups[1].SpreadFire = true; setups[0].FoeOrder = [1]; setups[2].FoeOrder = [1]; }
            var m = sim.SimulateMulti(setups, new Random(k), null, recordBattle: true);
            // nobody hits a soldier that already fell, and nobody hits after it fell itself
            var rec = m.Record!;
            var died = new Dictionary<int, int>();
            for (int i = 0; i < rec.Deaths.Count; i += 2) died[rec.Deaths[i + 1]] = rec.Deaths[i];
            for (int i = 0; i < rec.Hits.Count; i += 3)
            {
                int tick = rec.Hits[i], who = rec.Hits[i + 1], whom = rec.Hits[i + 2];
                if (died.TryGetValue(whom, out var dw) && dw < tick) problems.Add($"#{k}: soldier {who} hits {whom}, dead since tick {dw}, at tick {tick}");
                if (died.TryGetValue(who, out var da) && da < tick) problems.Add($"#{k}: soldier {who}, dead since tick {da}, hits at tick {tick}");
            }
            foreach (var (s, from, secs) in IdleFighters(m.Record!, Rules, MaxIdleSeconds))
                problems.Add($"#{k} {string.Join(" | ", setups.Select(x => x.ToString() + " [" + string.Join(",", x.Counts.Keys.Select(t => t.Id + ":" + x.RowOf(t))) + "]"))}: side {s.Side} {s.Type.Id} ({s.Row}) idle {secs:0.0} s from {from:0.0} s");
        }
        foreach (var p in problems.Take(30)) output.WriteLine(p);
        Assert.True(problems.Count == 0, $"{problems.Count} idle fighters, first: {problems.FirstOrDefault()}");
    }
}
