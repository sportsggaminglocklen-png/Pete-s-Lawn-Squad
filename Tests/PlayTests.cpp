// Plays thousands of downs with the computer on both sides and checks that football happens. Run: Tests/run.sh
#include "Core/PlaySim.h"

#include <cstdio>
#include <cstdlib>
#include <map>

using namespace Gridiron;
static int Failures = 0;
static long Checks = 0;
#define EXPECT(C) do { ++Checks; if (!(C)) { if (++Failures < 20) std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #C); } } while (0)

static bool Sane(const FPlaySim& P)
{
	for (const auto& A : P.Agents)
	{
		if (!std::isfinite(A.P.X + A.P.Y + A.P.Z + A.V.X + A.V.Y + A.Face)) return false;
		if (std::abs(A.P.X) > ApronX || std::abs(A.P.Y) > ApronY || A.P.Z < 0 || A.P.Z > 120) return false;
		if (A.V.Length2D() > 1150) return false;
	}
	return P.Ball.Position.Z >= 0 && std::isfinite(P.Ball.Position.X);
}

static void Plays(int Count)
{
	std::map<EResult, int> Results;
	std::array<int, 5> Thrown{}, Caught{};
	int Attempts = 0, Complete = 0, Missed = 0, Hits = 0, Jumps = 0;
	double Yards = 0, AfterCatch = 0, CatchX = 0, Air = 0, Longest = 0, Seconds = 0, MaxTime = 0;
	for (int N = 0; N < Count; ++N)
	{
		FPlaySim P;
		P.Setup((-30 + N % 50) * Yard, (N % 3 - 1) * HashY, N + 1);
		FInput In;
		In.bAutoPlay = true;
		double T = 0;
		int To = -1;
		while (P.Phase != EPhase::Dead && T < 40)
		{
			P.Advance(1 / 60.0, In);
			T += 1 / 60.0;
			EXPECT(Sane(P));
			for (EEvent E : P.Events)
			{
				if (E == EEvent::Throw) { ++Attempts; for (int I = 0; I < 5; ++I) if (Targets[I] == P.Target) ++Thrown[To = I]; Air += P.ArrivalTime - P.Time; }
				if (E == EEvent::Catch) { ++Complete; ++Caught[To]; CatchX = P.Agents[P.Carrier].P.X; }
				if (E == EEvent::MissedTackle) ++Missed;
				if (E == EEvent::Hit) ++Hits;
				if (E == EEvent::Jump) ++Jumps;
			}
		}
		EXPECT(P.Phase == EPhase::Dead);
		EXPECT(P.Result != EResult::None);
		++Results[P.Result];
		if (P.Result != EResult::Incomplete && P.Result != EResult::Intercepted) { const double G = (P.SpotX - P.Los) / Yard; Yards += G; Longest = std::max(Longest, G); }
		if (P.bPassCaught) AfterCatch += (P.SpotX - CatchX) / Yard;
		Seconds += P.Time; MaxTime = std::max(MaxTime, P.Time);
		for (int I = 0; I < 240; ++I) { P.Advance(1 / 60.0, In); EXPECT(Sane(P)); }
	}
	const double N = Count;
	std::printf("  %d plays: %.0f%% complete, %.1f yd/play, longest %.0f, sacks %.1f%%, int %.1f%%, TD %.1f%%, out %.1f%%\n", Count,
		100.0 * Complete / Attempts, Yards / N, Longest, 100 * Results[EResult::Sack] / N, 100 * Results[EResult::Intercepted] / N,
		100 * Results[EResult::Touchdown] / N, 100 * Results[EResult::OutOfBounds] / N);
	std::printf("  avg play %.1f s (max %.1f), avg flight %.2f s, %.1f yd after the catch, broken tackles %.0f%%, jumps %.1f%%\n", Seconds / N, MaxTime, Air / Attempts, AfterCatch / Complete, 100.0 * Missed / (Missed + Hits), 100 * Jumps / N);
	std::printf("  targets X %d/%d  slot %d/%d  TE %d/%d  Z %d/%d  RB %d/%d\n", Caught[0], Thrown[0], Caught[1], Thrown[1], Caught[2], Thrown[2], Caught[3], Thrown[3], Caught[4], Thrown[4]);
	// Close to real professional passing, with room for a video game.
	EXPECT(Complete > 0.55 * Attempts && Complete < 0.78 * Attempts);
	EXPECT(Yards / N > 4.5 && Yards / N < 9.5);
	EXPECT(Results[EResult::Sack] > 0.03 * N && Results[EResult::Sack] < 0.14 * N);
	EXPECT(Results[EResult::Intercepted] > 0.008 * N && Results[EResult::Intercepted] < 0.05 * N);
	EXPECT(Results[EResult::Touchdown] > 0 && MaxTime < 25);
	for (int I = 0; I < 5; ++I) EXPECT(Thrown[I] > Count / 50);
}

static void Throws()
{
	// Every receiver can be hit by the user at every power, and the ball really goes where the receiver is going.
	int Near = 0, Total = 0;
	for (int Seed = 1; Seed <= 40; ++Seed)
		for (int To = 0; To < 5; ++To)
			for (double Power : {0.0, 1.0})
			{
				FPlaySim P;
				P.Setup(-20 * Yard, 0, Seed);
				FInput In; In.bSnap = true;
				P.Advance(1 / 60.0, In);
				In = {};
				EXPECT(!P.CanThrow());
				while (P.Time < 1.8 && P.Phase == EPhase::Live) P.Advance(1 / 60.0, In);
				if (!P.CanThrow()) continue;
				In.ThrowTo = To; In.Power = Power;
				P.Advance(1 / 60.0, In);
				In = {};
				double Closest = 1e9;
				for (int I = 0; I < 400 && P.Phase == EPhase::Live && P.Carrier != Targets[To]; ++I)
				{
					P.Advance(1 / 60.0, In);
					if (P.bPassThrown) Closest = std::min(Closest, (P.Ball.Position - P.Agents[Targets[To]].P).Length2D());
				}
				if (!P.bPassThrown) continue; // hit while throwing
				++Total;
				Near += Closest < 130;
			}
	std::printf("  %d of %d user throws came within reach of the receiver\n", Near, Total);
	EXPECT(Total > 300 && Near > 0.88 * Total);
}

static void Adjusts()
{
	// Forcing the ball to one receiver over and over gets harder.
	for (int To : {0, 2})
	{
		double Caught[2] = {}, Gain[2] = {};
		const int N = 400;
		for (int K = 0; K < 2; ++K)
			for (int Seed = 1; Seed <= N; ++Seed)
			{
				FPlaySim P;
				P.KeyOn = Targets[To]; P.KeyLevel = K ? 3 : 0;
				P.Setup(-20 * Yard, 0, Seed);
				FInput In; In.bSnap = true; In.X = 0;
				P.Advance(1 / 60.0, In);
				In = {};
				while (P.Phase == EPhase::Live && P.Time < (To ? 1.8 : 2.8)) P.Advance(1 / 60.0, In);
				In.ThrowTo = To; In.Power = 1;
				P.Advance(1 / 60.0, In);
				In = {};
				while (P.Phase == EPhase::Live && P.Time < 20) { In.bAutoPlay = P.bPassCaught; P.Advance(1 / 60.0, In); }
				if (P.bPassCaught) { ++Caught[K]; Gain[K] += (P.SpotX - P.Los) / Yard; }
			}
		std::printf("  receiver %d: %.0f%% and %.1f yd a throw, falling to %.0f%% and %.1f yd when keyed on\n", To + 1, 100 * Caught[0] / N, Gain[0] / N, 100 * Caught[1] / N, Gain[1] / N);
		EXPECT(Gain[1] < 0.8 * Gain[0]);
	}
}

static void Rules()
{
	// Same seed, same game; frame rate does not matter.
	double End[2];
	for (int K = 0; K < 2; ++K)
	{
		FPlaySim P; P.Setup(0, 0, 99);
		FInput In; In.bAutoPlay = true;
		const int Fps = K ? 30 : 60;
		for (int I = 0; I < 12 * Fps; ++I) P.Advance(1.0 / Fps, In);
		End[K] = P.SpotX;
	}
	EXPECT(std::abs(End[0] - End[1]) < 1e-6);

	// Whole games.
	int Points = 0, Safeties = 0;
	const int GamesPlayed = 30;
	for (int Seed = 1; Seed <= GamesPlayed; ++Seed)
	{
		FGame G;
		G.Start(120, Seed);
		FInput In; In.bAutoPlay = true;
		int Guard = 0;
		while (!G.bOver && ++Guard < 60 * 60 * 40)
		{
			const int Down = G.Down; const double Los = G.Los, Need = G.FirstDownX; const int Drive = G.Drive;
			const bool bWasLive = G.Play.Phase == EPhase::Live;
			G.Advance(1 / 60.0, In);
			EXPECT(G.Down >= 1 && G.Down <= 4);
			EXPECT(G.ToGo() > 0 && std::abs(G.Los) < GoalLineX);
			EXPECT(G.Clock >= 0 && G.Clock <= 120);
			if (bWasLive && G.Play.Phase == EPhase::Dead && G.Drive == Drive)
			{
				if (G.bFirstDown) EXPECT(G.Los >= Need && G.Down == 1);
				else EXPECT(G.Down == Down + 1);
				if (G.Play.Result == EResult::Incomplete) EXPECT(G.Los == Los && !G.bClockRuns);
			}
			if (G.Play.Phase == EPhase::Dead && G.Play.DeadTime > 2) G.Next();
		}
		EXPECT(G.bOver && G.Quarter == 4);
		EXPECT(G.Score[0] % 6 == 0 && G.Score[1] % 2 == 0);
		Points += G.Score[0]; Safeties += G.Score[1] / 2;
	}
	std::printf("  %d games: %.1f points a game, %d safeties\n", GamesPlayed, double(Points) / GamesPlayed, Safeties);

	// The runner answers the stick, and running out of bounds stops the clock.
	FGame G; G.Start(180, 5);
	FInput In; In.bSnap = true; G.Advance(1 / 60.0, In); In = {};
	In.Y = 1; In.bSprint = true;
	for (int I = 0; I < 60 * 12 && G.Play.Phase == EPhase::Live; ++I) { In.X = G.Play.Time > .5 ? .55 : -.2; G.Advance(1 / 60.0, In); }
	EXPECT(G.Play.Phase == EPhase::Dead);
	EXPECT(G.Play.SpotY > 300);
}

int main(int Argc, char** Argv)
{
	std::puts("plays"); Plays(Argc > 1 ? std::atoi(Argv[1]) : 3000);
	std::puts("throws"); Throws();
	std::puts("adjusts"); Adjusts();
	std::puts("rules"); Rules();
	std::printf("%ld checks, %d failed\n", Checks, Failures);
	return Failures ? 1 : 0;
}
