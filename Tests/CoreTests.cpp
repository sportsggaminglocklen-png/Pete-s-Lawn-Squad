// Tests for the engine-independent core. Run: Tests/run.sh
#include "Core/BroadcastCamera.h"

#include <cstdio>
#include <cstring>

using namespace Gridiron;

static int Failures = 0, Checks = 0;
#define EXPECT(C) do { ++Checks; if (!(C)) { ++Failures; std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #C); } } while (0)
static bool Near(double A, double B, double Tol = 1e-6) { return std::abs(A - B) <= Tol; }

static bool Painted(const std::vector<FPaintRect>& L, double X, double Y, EPaint P)
{
	for (const auto& R : L)
		if (R.Paint == P && X >= R.X0 && X <= R.X1 && Y >= R.Y0 && Y <= R.Y1) return true;
	return false;
}

static void FieldTests()
{
	const auto L = BuildFieldLayout();
	EXPECT(Near(EndLineX * 2 / Yard, 120));
	EXPECT(Near(SidelineY * 2 / Foot, 160));
	double Ground = 0;
	for (const auto& R : L)
	{
		EXPECT(R.X0 < R.X1 && R.Y0 < R.Y1);
		EXPECT(std::abs(R.X0) <= ApronX + 1e-6 && std::abs(R.Y1) <= ApronY + 1e-6);
		if (R.Paint != EPaint::White) Ground += (R.X1 - R.X0) * (R.Y1 - R.Y0);
	}
	// Ground colours cover the surface exactly once: no holes, no z-fighting overlap.
	EXPECT(Near(Ground / (4 * ApronX * ApronY), 1.0, 1e-9));
	for (int Y = -45; Y <= 45; Y += 5) EXPECT(Painted(L, Y * Yard, 0, EPaint::White));
	EXPECT(!Painted(L, 2.5 * Yard, 0, EPaint::White));
	EXPECT(Painted(L, 1 * Yard, HashY + 10, EPaint::White));
	EXPECT(!Painted(L, 1 * Yard, HashY - 10, EPaint::White));
	// Field is the same viewed from either side (180 degree rotation).
	for (double X = -5400; X < 5400; X += 37)
		for (double Y = -2400; Y < 2400; Y += 41)
			EXPECT(Painted(L, X, Y, EPaint::White) == Painted(L, -X, -Y, EPaint::White));
	// "20" at the opponent 20 on the right sideline: 2 on the -X side. Only the 0 has an upper-left stroke.
	const double UpperY = SidelineY - 12 * Yard - 4.2 * Foot;
	EXPECT(!Painted(L, 30 * Yard - 4.8 * Foot, UpperY, EPaint::White));
	EXPECT(Painted(L, 30 * Yard + 1.2 * Foot, UpperY, EPaint::White));

	EXPECT(DescribeSpot(-25 * Yard, 0) == "OWN 25");
	EXPECT(DescribeSpot(30 * Yard, 0) == "OPP 20");
	EXPECT(DescribeSpot(0, 0) == "MIDFIELD");
	EXPECT(DescribeSpot(GoalLineX - 1, 0) == "OPP 1");
	EXPECT(DescribeSpot(GoalLineX, 0) == "OPPONENT END ZONE");
	EXPECT(DescribeSpot(-55 * Yard, 0) == "OWN END ZONE");
	EXPECT(DescribeSpot(0, SidelineY) == "OUT OF BOUNDS");
	EXPECT(DescribeSpot(EndLineX, 0) == "OUT OF BOUNDS");
}

static FBallSim Fly(double Fps, std::uint32_t Seed, double Seconds)
{
	FBallSim B;
	B.Launch({0, 0, 180}, ThrowVelocity(1, 0, 2000, 25, {}), Seed);
	for (int I = 0; I < std::lround(Seconds * Fps); ++I) B.Advance(1 / Fps);
	return B;
}

static void BallTests()
{
	FBallSim B;
	B.Launch({0, 0, 180}, ThrowVelocity(1, 0, 2000, 25, {}), 7);
	double Apex = 0, T = 0;
	while (B.State == EBallState::InAir && T < 10)
	{
		EXPECT(!B.CanBePickedUp());
		B.Advance(FBallSim::Step);
		T += FBallSim::Step;
		Apex = std::max(Apex, B.Position.Z);
	}
	std::printf("  throw: %.1f yd, %.2f s, apex %.1f ft\n", B.Position.X / Yard, T, Apex / Foot);
	EXPECT(B.Position.X / Yard > 30 && B.Position.X / Yard < 40);
	EXPECT(B.CanBePickedUp());
	const double Landing = B.Position.X;
	for (int I = 0; I < 60 * 20; ++I) { B.Advance(1 / 60.0); EXPECT(B.Position.Z >= FBallSim::Radius - 1e-6); }
	EXPECT(B.State == EBallState::AtRest);
	std::printf("  comes to rest %.1f yd after landing\n", (B.Position.X - Landing) / Yard);

	const auto A30 = Fly(30, 3, 1.5), A60 = Fly(60, 3, 1.5), A144 = Fly(144, 3, 1.5);
	EXPECT((A30.Position - A60.Position).Length() < 10);
	EXPECT((A144.Position - A60.Position).Length() < 10); // within one substep of travel
	EXPECT((Fly(60, 3, 6).Position - Fly(60, 3, 6).Position).Length() == 0);
	EXPECT((Fly(60, 3, 6).Position - Fly(60, 4, 6).Position).Length() > 1);

	// Carrier momentum, unnormalised aim, zero aim.
	const FVec V = ThrowVelocity(0, 5, 1000, 0, {300, 0, 0});
	EXPECT(Near(V.X, 300) && Near(V.Y, 1000));
	EXPECT(Near(ThrowVelocity(0, 0, 1000, 0, {}).X, 0));

	// Every direction from a corner stays on the surface and comes to rest.
	for (int Deg = 0; Deg < 360; Deg += 5)
	{
		FBallSim C;
		const double R = Deg * 3.14159265 / 180;
		C.Launch({EndLineX, SidelineY, 180}, ThrowVelocity(std::cos(R), std::sin(R), 2600, 30, {}), Deg);
		for (int I = 0; I < 60 * 25; ++I) C.Advance(1 / 60.0);
		EXPECT(C.State == EBallState::AtRest);
		EXPECT(std::abs(C.Position.X) <= ApronX && std::abs(C.Position.Y) <= ApronY);
	}

	B.Hold();
	B.Advance(1);
	EXPECT(B.State == EBallState::Held && !B.CanBePickedUp());
}

/** Screen position in [-1, 1] on both axes for a 16:9 view. */
static bool OnScreen(const FCameraPose& C, const FVec& P, double Fov, double Margin)
{
	const FVec D = C.LookAt - C.Position;
	const FVec F = D * (1 / D.Length());
	const double Fl = F.Length2D();
	const FVec R{-F.Y / Fl, F.X / Fl, 0};
	const FVec U{-F.X * F.Z / Fl, -F.Y * F.Z / Fl, Fl};
	auto Dot = [](const FVec& A, const FVec& B) { return A.X * B.X + A.Y * B.Y + A.Z * B.Z; };
	const FVec V = P - C.Position;
	const double Depth = Dot(V, F), Tan = std::tan(Fov * 3.14159265 / 360);
	return Depth > 0 && std::abs(Dot(V, R) / (Depth * Tan)) < Margin && std::abs(Dot(V, U) / (Depth * Tan * 9 / 16)) < Margin;
}

static void CameraTests()
{
	FBroadcastCamera Cam;
	const double Fov = Cam.Tuning.FieldOfView;
	// Standing anywhere, the whole player is on screen.
	for (double X = -ApronX; X <= ApronX; X += 300)
		for (double Y = -ApronY; Y <= ApronY; Y += 300)
		{
			Cam.Cut();
			const auto Pose = Cam.Update({X, Y, 0}, {}, 0.016);
			EXPECT(OnScreen(Pose, {X, Y, 0}, Fov, 0.95) && OnScreen(Pose, {X, Y, 200}, Fov, 0.95));
		}
	// Zig-zagging at a top-end sprint does not lose the player.
	Cam.Cut();
	FVec P{-3000, 0, 0};
	for (int I = 0; I < 60 * 30; ++I)
	{
		const int Leg = (I / 60) % 4;
		const FVec V{Leg == 0 ? 950.0 : Leg == 2 ? -950.0 : 0, Leg == 1 ? 950.0 : Leg == 3 ? -950.0 : 0, 0};
		P = P + V * (1 / 60.0);
		const auto Pose = Cam.Update(P, V, 1 / 60.0);
		EXPECT(OnScreen(Pose, P, Fov, 0.95));
		EXPECT(OnScreen(Pose, P + FVec{0, 0, 200}, Fov, 0.95));
	}
	// Same settle at 30 and 120 fps.
	double Settled[2];
	int Index = 0;
	for (int Fps : {30, 120})
	{
		FBroadcastCamera C;
		C.Update({}, {}, 0);
		FCameraPose Pose;
		for (int I = 0; I < Fps / 2; ++I) Pose = C.Update({1000, 0, 0}, {}, 1.0 / Fps);
		Settled[Index++] = Pose.Position.X;
	}
	EXPECT(Near(Settled[0], Settled[1], 1e-6));
}

/** "--dump": layout and camera shots as text, for eyeballing the field outside Unreal. */
static void Dump()
{
	for (const auto& R : BuildFieldLayout()) std::printf("R %d %f %f %f %f\n", int(R.Paint), R.X0, R.Y0, R.X1, R.Y1);
	FBroadcastCamera C;
	for (FVec P : {FVec{-25 * Yard, 0, 0}, FVec{42 * Yard, 15 * Yard, 0}})
	{
		C.Cut();
		const auto Q = C.Update(P, {}, 0);
		std::printf("C %f %f %f %f %f %f %f %f %f\n", Q.Position.X, Q.Position.Y, Q.Position.Z, Q.LookAt.X, Q.LookAt.Y, Q.LookAt.Z, P.X, P.Y, C.Tuning.FieldOfView);
	}
}

int main(int Argc, char** Argv)
{
	if (Argc > 1 && !std::strcmp(Argv[1], "--dump")) { Dump(); return 0; }
	std::puts("field"); FieldTests();
	std::puts("ball"); BallTests();
	std::puts("camera"); CameraTests();
	std::printf("%d checks, %d failed\n", Checks, Failures);
	return Failures ? 1 : 0;
}
