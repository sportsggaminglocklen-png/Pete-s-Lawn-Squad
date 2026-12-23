// Exposes the engine-independent game core to the browser. Build with Web/build.sh.
#include "Core/BroadcastCamera.h"
#include "Core/PlaySim.h"
using namespace Gridiron;
#define EXPORT(n) extern "C" __attribute__((export_name(#n)))

static FGame Game;
static FBroadcastCamera Camera;
static FInput In;
static std::vector<FPaintRect> Layout;
static double Out[400];

EXPORT(out) double* out() { return Out; }
EXPORT(layout) int layout()
{
	Layout = BuildFieldLayout(false);
	return static_cast<int>(Layout.size());
}
EXPORT(rect) void rect(int I)
{
	const FPaintRect& R = Layout[I];
	Out[0] = R.X0; Out[1] = R.Y0; Out[2] = R.X1; Out[3] = R.Y1; Out[4] = static_cast<int>(R.Paint);
}
EXPORT(start) void start(double Quarter, unsigned Seed) { Game.Start(Quarter, Seed); }
EXPORT(next) void next() { Game.Next(); }
EXPORT(move) void move(double X, double Y, int Sprint, int Auto) { In.X = X; In.Y = Y; In.bSprint = Sprint; In.bAutoPlay = Auto; }
EXPORT(press) void press(int Snap, int Dive, int Juke) { In.bSnap = Snap; In.bDive = Dive; In.Juke = Juke; }
EXPORT(pass) void pass(int To, double Power) { In.ThrowTo = To; In.Power = Power; }

/** Runs the game and writes everything the presentation needs. Returns the events as a bit mask. */
EXPORT(advance) int advance(double Dt)
{
	Game.Advance(Dt, In);
	In.bSnap = In.bDive = false; In.Juke = 0; In.ThrowTo = -1;
	const FPlaySim& P = Game.Play;
	const double Ahead = P.Leftover();
	int Events = 0;
	for (EEvent E : P.Events) Events |= 1 << static_cast<int>(E);
	double* O = Out;
	for (double V : {double(int(P.Phase)), double(int(P.Result)), P.Time, P.DeadTime, double(P.Carrier), double(P.Target), P.Los, P.BallY,
		P.SpotX, P.SpotY, P.Arrival.X, P.Arrival.Y, P.ArrivalTime, double(P.bPassThrown), double(P.bPassCaught), double(P.CanThrow()),
		double(Game.Score[0]), double(Game.Score[1]), double(Game.Quarter), double(Game.Down), Game.ToGo(), Game.FirstDownX, Game.Clock,
		double(Game.bOver), Game.Gain, double(Game.bFirstDown), double(Game.bTurnoverOnDowns), double(Game.GoalToGo()), Game.Los, double(Game.Drive), double(P.KeyLevel)}) *O++ = V;
	O = Out + 32;
	const FVec B = P.Ball.Position + (P.Ball.State == EBallState::Held ? FVec{} : P.Ball.Velocity * Ahead);
	for (double V : {B.X, B.Y, B.Z, P.Ball.Velocity.X, P.Ball.Velocity.Y, P.Ball.Velocity.Z, double(int(P.Ball.State))}) *O++ = V;
	O = Out + 40;
	// Chance of completing a throw to each receiver right now; -1 until known. One receiver is refreshed per frame.
	static double Odds[5];
	static unsigned Turn = 0;
	if (P.CanThrow())
	{
		const int T = ++Turn % 5;
		const double Now = P.Odds(T, 0.6, Turn);
		Odds[T] = Odds[T] < 0 ? Now : Odds[T] + (Now - Odds[T]) * 0.35;
	}
	else for (double& V : Odds) V = -1;
	for (double V : Odds) *O++ = V;
	O = Out + 48;
	for (const FAgent& A : P.Agents)
		for (double V : {A.P.X + A.V.X * Ahead, A.P.Y + A.V.Y * Ahead, A.P.Z, A.V.X, A.V.Y, A.Face, double(int(A.Act)), A.ActTime + Ahead, double(A.Engaged), 0.0}) *O++ = V;
	return Events;
}
EXPORT(route) int route(int Role)
{
	const auto R = Game.Play.RoutePoints(Role);
	double* O = Out;
	for (const FVec& P : R) { *O++ = P.X; *O++ = P.Y; }
	return static_cast<int>(R.size());
}
/** The Stage 1 follow camera. */
EXPORT(cut) void cut() { Camera.Cut(); }
EXPORT(camera) void camera(double X, double Y, double Vx, double Vy, double Dt)
{
	const auto C = Camera.Update({X, Y, 0}, {Vx, Vy, 0}, Dt);
	Out[0] = C.Position.X; Out[1] = C.Position.Y; Out[2] = C.Position.Z; Out[3] = C.LookAt.X; Out[4] = C.LookAt.Y; Out[5] = C.LookAt.Z;
}
