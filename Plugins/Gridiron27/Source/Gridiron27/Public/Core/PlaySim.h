// Engine-independent 11-on-11 passing play: routes, protection, rush, coverage, throw, catch, pursuit, tackle.
// Units: cm, seconds. The offence attacks +X. Presentation reads the agents; it never changes them.
#pragma once

#include "Core/BallSim.h"

#include <array>
#include <vector>

namespace Gridiron
{
	enum ERole
	{
		QB, RB, LT, LG, OC, RG, RT, WRX, SLOT, TE, WRZ,       // offence
		LE, DT1, DT2, RE, LB1, LB2, CB1, NB, CB2, FS, SS,     // defence
		RoleCount
	};
	constexpr int OffenceCount = 11;
	/** Throwing targets, in button order. */
	constexpr std::array<int, 5> Targets = {WRX, SLOT, TE, WRZ, RB};

	enum class EAct
	{
		Stance, Move, Block, Throw, Catch, JumpCatch, Juke, Dive,
		Tackling, Tackled, Stumble, Down, GetUp, Celebrate
	};
	enum class EPhase { PreSnap, Live, Dead };
	enum class EResult { None, Tackled, OutOfBounds, Incomplete, Intercepted, Sack, Touchdown, Safety };
	enum class EEvent { Snap, Throw, Catch, Drop, BreakUp, Interception, Hit, MissedTackle, Shed, PlayDead, Jump };

	struct FInput
	{
		double X = 0, Y = 0;      // field direction, length up to 1
		bool bSprint = false;
		bool bSnap = false;       // the rest are single presses
		bool bDive = false;
		int Juke = 0;             // -1 left, +1 right
		int ThrowTo = -1;         // index into Targets
		double Power = 0;         // 0 lob .. 1 bullet
		bool bAutoPlay = false;   // the computer plays the quarterback and the runner
	};

	struct FAgent
	{
		int Role = 0;
		bool bOffence = true;
		FVec P, V;                // P.Z is the height of the feet (jumps)
		double Face = 0;          // radians, 0 looks along +X
		EAct Act = EAct::Stance;
		double ActTime = 0;
		// Ability
		double Speed = 800, Accel = 700, Hands = 0.6, Power = 0.5, Skill = 0.5;
		// Play state
		int Waypoint = 0;
		int Engaged = -1;
		double ShedIn = 0, FreeUntil = 0, NextTackle = 0;
		bool bTriedCatch = false;
	};

	class FPlaySim
	{
	public:
		static constexpr double Tick = 1.0 / 60.0;

		std::array<FAgent, RoleCount> Agents;
		FBallSim Ball;
		EPhase Phase = EPhase::PreSnap;
		EResult Result = EResult::None;
		std::vector<EEvent> Events;       // since the last Advance
		double Time = 0;                  // since the snap
		double DeadTime = 0;
		double Los = 0, BallY = 0, SpotX = 0, SpotY = 0;
		int Carrier = -1;
		int Target = -1;                  // receiver of the pass in the air
		bool bPassThrown = false, bPassCaught = false;
		FVec Arrival;                     // where the pass comes down to hand height
		double ArrivalTime = 0;
		/** A receiver the defence has seen too much of, and how closely (0..3) it is sitting on him. */
		int KeyOn = -1, KeyLevel = 0;

		void Setup(double LineOfScrimmage, double SpotSide, std::uint32_t Seed)
		{
			Random = Seed * 2654435761u + 12345u;
			for (int I = 0; I < 4; ++I) Rand();
			Los = LineOfScrimmage;
			if (KeyOn < 0) KeyLevel = 0;
			BallY = std::min(std::max(SpotSide, -HashY), HashY);
			Phase = EPhase::PreSnap;
			Result = EResult::None;
			Time = DeadTime = Accumulator = 0;
			Carrier = OC;
			Target = -1;
			bPassThrown = bPassCaught = false;
			WindUp = -1;
			AutoRead = 0;
			FirstRead = static_cast<int>(Rand() * 5);
			Events.clear();
			for (auto& Row : History) Row.fill({});
			for (int R = 0; R < RoleCount; ++R) Place(R);
			Ball.Hold();
			Ball.Position = {Los, BallY, 20};
		}

		void Advance(double DeltaSeconds, const FInput& Input)
		{
			Events.clear();
			FInput In = Input;
			Accumulator += std::min(std::max(DeltaSeconds, 0.0), 0.25);
			// A press must not be lost on a frame too short to run a tick.
			if (In.bSnap) bSnapPressed = true;
			if (In.bDive) bDivePressed = true;
			if (In.Juke) JukePressed = In.Juke;
			if (In.ThrowTo >= 0) { ThrowPressed = In.ThrowTo; PowerPressed = In.Power; }
			while (Accumulator >= Tick)
			{
				Accumulator -= Tick;
				In.bSnap = bSnapPressed; In.bDive = bDivePressed; In.Juke = JukePressed;
				In.ThrowTo = ThrowPressed; In.Power = PowerPressed;
				bSnapPressed = bDivePressed = false; JukePressed = 0; ThrowPressed = -1;
				Step(In);
			}
		}

		/** Time not yet simulated, for smooth drawing between ticks. */
		double Leftover() const { return Accumulator; }

		bool CanThrow() const
		{
			return Phase == EPhase::Live && Carrier == QB && !bPassThrown && WindUp < 0 && Time > SnapTime
				&& Agents[QB].P.X < Los && Agents[QB].Act != EAct::Tackled && Agents[QB].Act != EAct::Dive;
		}

		/** Where a route runner will be after Seconds, by running the same steering ahead of time. */
		FVec Predict(int Role, double Seconds) const
		{
			FAgent A = Agents[Role];
			for (double T = 0; T < Seconds; T += 0.05) RunRoute(A, 0.05);
			return A.P;
		}

		/** Distance from a receiver to the closest defender, after Seconds of running. */
		double Openness(int Role, double Seconds = 0) const
		{
			const FVec R = Seconds > 0 ? Predict(Role, Seconds) : Agents[Role].P;
			double Best = 1e9;
			for (int D = OffenceCount; D < RoleCount; ++D)
			{
				const FVec Q = Agents[D].P + Agents[D].V * (Seconds * 0.6);
				Best = std::min(Best, Flat(Q - R));
			}
			return Best;
		}

		/** Seconds by which the ball beats the nearest free defender to the spot; negative means contested. */
		double Window(int Role, double Flight) const
		{
			const FVec Spot = Predict(Role, Flight);
			double Best = 9;
			for (int D = LB1; D < RoleCount; ++D)
			{
				const FAgent& Q = Agents[D];
				if (!Upright(Q)) continue;
				// Momentum carries him for the moment it takes to react.
				const double Gap = Flat(Spot - (Q.P + Q.V * 0.25)) - 90;
				// The man covering a route that is about to break is running the wrong way.
				const bool bBreaks = ManFor(D) == Role && Dot(Unit(Spot - Agents[Role].P), Unit(Agents[Role].V)) < 0.8;
				Best = std::min(Best, (bBreaks ? 0.62 : 0.25) + std::max(Gap, 0.0) / (Q.Speed * 0.92) - Flight);
			}
			return Best;
		}

		/** Chance (0..1) of completing a throw made now, found by playing it out on a copy of the game. */
		double Odds(int TargetIndex, double Power, std::uint32_t Seed) const
		{
			FPlaySim Copy = *this;
			Copy.Random = Random ^ (Seed * 2654435761u + 1u);
			Copy.CatchChance = 0;
			FInput In;
			In.ThrowTo = TargetIndex;
			In.Power = Power;
			for (int I = 0; I < 260 && Copy.Phase == EPhase::Live && !Copy.bPassCaught && !Copy.bTipped; ++I)
			{
				Copy.Step(In);
				In.ThrowTo = -1;
			}
			return Copy.CatchChance;
		}

		std::vector<FVec> RoutePoints(int Role) const
		{
			std::vector<FVec> Out;
			for (const auto& W : Route(Role)) Out.push_back(RoutePoint(Role, W));
			return Out;
		}

	private:
		static constexpr double SnapTime = 0.38, WindUpTime = 0.30;
		static constexpr int HistoryLength = 32;

		double Accumulator = 0, WindUp = -1, WindPower = 0;
		double AutoRead = 0, ThrowTime = 0;
		int FirstRead = 0;
		bool bSnapPressed = false, bDivePressed = false;
		int JukePressed = 0, ThrowPressed = -1;
		double PowerPressed = 0;
		std::uint32_t Random = 1;
		std::array<std::array<FVec, HistoryLength * 2>, OffenceCount> History; // position, velocity pairs

		double Rand()
		{
			Random ^= Random << 13; Random ^= Random >> 17; Random ^= Random << 5;
			return (Random >> 8) / 16777216.0;
		}
		double Gauss() { return Rand() + Rand() + Rand() + Rand() - 2.0; } // sd about 0.58
		static double Flat(const FVec& V) { return V.Length2D(); }
		static FVec Unit(const FVec& V)
		{
			const double L = Flat(V);
			return L > 1e-6 ? FVec{V.X / L, V.Y / L, 0} : FVec{};
		}
		static double Dot(const FVec& A, const FVec& B) { return A.X * B.X + A.Y * B.Y; }
		static double Clamp(double V, double Lo, double Hi) { return std::min(std::max(V, Lo), Hi); }
		static double Bearing(const FVec& V) { return std::atan2(V.Y, V.X); }
		static bool Upright(const FAgent& A)
		{
			return A.Act != EAct::Tackled && A.Act != EAct::Tackling && A.Act != EAct::Down && A.Act != EAct::GetUp
				&& A.Act != EAct::Stumble && A.Act != EAct::Dive;
		}
		void Set(FAgent& A, EAct Act)
		{
			if (A.Act != Act) { A.Act = Act; A.ActTime = 0; }
		}

		// ---- Formation -------------------------------------------------------------------------------------

		void Place(int R)
		{
			struct FSpot { double X, Y; bool bWide; double Speed, Accel, Hands, Power, Skill; };
			static const FSpot Spots[RoleCount] = {
				{-460, 0, false, 760, 620, .5, .45, .85}, {-470, 165, false, 910, 800, .80, .55, .7},
				{-85, -262, false, 560, 520, .1, .82, .8}, {-75, -130, false, 540, 500, .1, .82, .78}, {-55, 0, false, 540, 500, .1, .80, .78},
				{-75, 130, false, 540, 500, .1, .82, .78}, {-85, 262, false, 560, 520, .1, .82, .8},
				{-60, -1750, true, 945, 800, .90, .4, .85}, {-130, -900, true, 950, 830, .88, .35, .85},
				{-70, 400, false, 830, 680, .85, .65, .75}, {-130, 1750, true, 930, 800, .90, .42, .85},
				{75, -345, false, 730, 640, .2, .78, .8}, {75, -85, false, 640, 560, .1, .85, .78}, {75, 110, false, 640, 560, .1, .85, .78},
				{75, 360, false, 730, 640, .2, .78, .8}, {460, -190, false, 850, 700, .35, .62, .75}, {460, 300, false, 850, 700, .35, .62, .75},
				{640, -1690, true, 935, 790, .5, .45, .8}, {520, -840, true, 930, 790, .5, .45, .78}, {620, 1690, true, 930, 790, .5, .45, .78},
				{1350, -760, true, 925, 770, .55, .52, .8}, {1200, 780, true, 915, 770, .52, .56, .8}};
			const FSpot& S = Spots[R];
			FAgent A;
			A.Role = R;
			A.bOffence = R < OffenceCount;
			// Wide players line up on the field, the rest on the ball.
			A.P = {Los + S.X, S.bWide ? S.Y + BallY * 0.35 : BallY + S.Y, 0};
			if (!A.bOffence) A.P.X = std::min(A.P.X, EndLineX - 90 - (R >= FS ? 0 : 60));
			A.Face = A.bOffence ? 0 : 3.14159265358979;
			A.Speed = S.Speed * (0.98 + 0.04 * Rand());
			A.Accel = S.Accel; A.Hands = S.Hands; A.Power = S.Power; A.Skill = S.Skill;
			Agents[R] = A;
		}

		// ---- Movement --------------------------------------------------------------------------------------

		/** Legs: quick off the mark, slow to add the last few mph, and hard cuts cost speed. */
		static void Steer(FAgent& A, FVec Want, double Dt)
		{
			const double Top = A.Speed, WantSpeed = Flat(Want);
			if (WantSpeed > Top) Want = Want * (Top / WantSpeed);
			const double Speed = Flat(A.V);
			const FVec Dir = Speed > 20 ? Unit(A.V) : Unit(Want);
			const FVec Side{-Dir.Y, Dir.X, 0};
			const FVec D = Want - A.V;
			const double Forward = A.Accel * std::max(0.12, 1.25 - Speed / Top);
			const double Along = Clamp(Dot(D, Dir), -A.Accel * 1.35 * Dt, Forward * Dt);
			const double Across = Clamp(Dot(D, Side), -A.Accel * 1.25 * Dt, A.Accel * 1.25 * Dt);
			A.V = A.V + Dir * Along + Side * Across;
			A.V.Z = 0;
			A.P.X += A.V.X * Dt;
			A.P.Y += A.V.Y * Dt;
		}

		static void Turn(FAgent& A, double Bear, double Dt, double Rate = 9)
		{
			double D = Bear - A.Face;
			D = std::atan2(std::sin(D), std::cos(D));
			A.Face += Clamp(D, -Rate * Dt, Rate * Dt);
		}

		static void Go(FAgent& A, const FVec& To, double Pace, double Dt)
		{
			Steer(A, Unit(To - A.P) * (A.Speed * Pace), Dt);
			if (Flat(A.V) > 60) Turn(A, Bearing(A.V), Dt);
		}

		// ---- Routes: "levels" ------------------------------------------------------------------------------

		struct FLeg { double X, Y; bool bStop; };
		static const std::vector<FLeg>& Route(int Role)
		{
			static const std::vector<FLeg> Dig = {{960, 0, false}, {1060, 600, false}, {1080, 3200, false}};
			static const std::vector<FLeg> Seam = {{900, 40, false}, {5200, 140, false}};
			static const std::vector<FLeg> Drag = {{250, -60, false}, {420, -900, false}, {520, -2500, false}};
			static const std::vector<FLeg> Comeback = {{1230, 0, false}, {980, 330, true}};
			static const std::vector<FLeg> Swing = {{420, 700, false}, {760, 1250, false}, {3200, 1500, false}};
			static const std::vector<FLeg> None;
			switch (Role)
			{
			case WRX: return Dig;
			case SLOT: return Seam;
			case TE: return Drag;
			case WRZ: return Comeback;
			case RB: return Swing;
			default: return None;
			}
		}

		FVec RoutePoint(int Role, const FLeg& L) const
		{
			// Legs are measured from where the player lined up.
			const FAgent Start = LinedUp(Role);
			return {Clamp(Start.P.X + L.X, -EndLineX, EndLineX - 150), Clamp(Start.P.Y + L.Y, -SidelineY + 130, SidelineY - 130), 0};
		}
		FAgent LinedUp(int Role) const
		{
			FAgent A;
			static const double X[OffenceCount] = {-460, -470, 0, 0, 0, 0, 0, -60, -130, -70, -130};
			static const double Y[OffenceCount] = {0, 165, 0, 0, 0, 0, 0, -1750, -900, 400, 1750};
			const bool bWide = Role == WRX || Role == SLOT || Role == WRZ;
			A.P = {Los + X[Role], bWide ? Y[Role] + BallY * 0.35 : BallY + Y[Role], 0};
			return A;
		}

		void RunRoute(FAgent& A, double Dt) const
		{
			const auto& Legs = Route(A.Role);
			if (Legs.empty()) return;
			const FLeg& Leg = Legs[std::min<std::size_t>(A.Waypoint, Legs.size() - 1)];
			const FVec To = RoutePoint(A.Role, Leg);
			const FVec D = To - A.P;
			const double Left = Flat(D);
			const bool bLast = A.Waypoint + 1 >= static_cast<int>(Legs.size());
			double Pace = 1;
			if (bLast)
			{
				// Settle at a stopping point, or at the edge of the field.
				if (Left < 140) Pace = Clamp(Left / 140, 0, 1) * 0.6;
				Steer(A, Unit(D) * (A.Speed * Pace), Dt);
				if (Leg.bStop && Left < 260) Turn(A, Bearing(FVec{Los - 500, BallY, 0} - A.P), Dt);
				else if (Flat(A.V) > 60) Turn(A, Bearing(A.V), Dt);
				return;
			}
			// Sink the hips before a sharp break.
			const FVec Next = RoutePoint(A.Role, Legs[A.Waypoint + 1]) - To;
			const double Straight = Dot(Unit(D), Unit(Next));
			const double Corner = A.Speed * Clamp(0.62 + 0.38 * Straight, 0.30, 1);
			const double Limit = std::sqrt(Corner * Corner + 2 * A.Accel * 1.25 * std::max(0.0, Left - 60));
			Steer(A, Unit(D) * std::min(A.Speed, Limit), Dt);
			Turn(A, Bearing(A.V), Dt);
			if (Left < 75 || Dot(D, Unit(A.V)) < 0) ++A.Waypoint;
		}

		// ---- One tick --------------------------------------------------------------------------------------

		void Step(const FInput& In)
		{
			for (auto& A : Agents) A.ActTime += Tick;
			if (Phase == EPhase::PreSnap)
			{
				Time += Tick;
				if (In.bSnap || (In.bAutoPlay && Time > 1.2)) Snap();
				return;
			}
			Time += Tick;
			if (Phase == EPhase::Dead)
			{
				DeadTime += Tick;
				AfterPlay();
				return;
			}
			Remember();
			if (Carrier == OC && Time >= SnapTime) { Carrier = QB; }
			Engage();
			Offence(In);
			Defence();
			Physics();
			if (Carrier >= 0) Tackles();
			if (bPassThrown && Carrier < 0) Pass();
			if (Phase == EPhase::Live && Carrier >= 0 && Carrier != OC) Boundaries();
			if (Phase == EPhase::Live && Carrier >= 0) Ball.Position = Agents[Carrier].P + FVec{0, 0, 110};
		}

		void Snap()
		{
			Phase = EPhase::Live;
			Time = 0;
			Events.push_back(EEvent::Snap);
			for (auto& A : Agents) Set(A, EAct::Move);
			for (auto& Row : History) Row.fill({});
			for (int I = 0; I < HistoryLength; ++I) Remember();
		}

		void Remember()
		{
			for (int R = 0; R < OffenceCount; ++R)
			{
				auto& H = History[R];
				for (int I = HistoryLength - 1; I > 0; --I) { H[I * 2] = H[I * 2 - 2]; H[I * 2 + 1] = H[I * 2 - 1]; }
				H[0] = Agents[R].P; H[1] = Agents[R].V;
			}
		}

		// ---- Offence ---------------------------------------------------------------------------------------

		void Offence(const FInput& In)
		{
			for (int R = 0; R < OffenceCount; ++R)
			{
				FAgent& A = Agents[R];
				if (R == Carrier) { if (R == QB) Quarterback(A, In); else if (R != OC) Runner(A, In); continue; }
				if (!Recover(A) || A.Engaged >= 0) continue;
				if (R >= LT && R <= RT) { Protect(A); continue; }
				if (R == QB) { Steer(A, {}, Tick); continue; }
				if (bPassCaught) { LeadBlock(A); continue; }
				if (bPassThrown && R == Target) { TrackBall(A); continue; }
				RunRoute(A, Tick);
			}
		}

		void Quarterback(FAgent& A, const FInput& In)
		{
			if (!Upright(A)) { Slide(A); return; }
			const bool bBehindLine = A.P.X < Los;
			FVec Want{In.X, In.Y, 0};
			int ThrowTo = In.ThrowTo;
			double Power = In.Power;
			if (In.bAutoPlay)
			{
				Want = AutoMove();
				ThrowTo = AutoThrow(Power);
			}
			if (Flat(Want) > 1) Want = Unit(Want);
			if (WindUp >= 0)
			{
				Set(A, EAct::Throw);
				WindUp += Tick;
				Steer(A, Want * (A.Speed * 0.25), Tick);
				Turn(A, Bearing(Agents[Target].P - A.P), Tick, 14);
				if (WindUp >= WindUpTime) Release();
				return;
			}
			if (ThrowTo >= 0 && ThrowTo < static_cast<int>(Targets.size()) && CanThrow())
			{
				Target = Targets[ThrowTo];
				WindPower = Clamp(Power, 0, 1);
				WindUp = 0;
				return;
			}
			if (Time < SnapTime + 0.1) { Steer(A, {-150, 0, 0}, Tick); return; }
			if (!bBehindLine) { Runner(A, In); return; }
			const double Pace = In.bSprint ? 1.0 : 0.62;
			Steer(A, Want * (A.Speed * Pace), Tick);
			// Eyes downfield unless he takes off.
			if (In.bSprint && Flat(A.V) > 250) Turn(A, Bearing(A.V), Tick);
			else Turn(A, 0, Tick, 6);
		}

		FVec AutoMove() const
		{
			const FAgent& A = Agents[QB];
			FVec Want = Unit(FVec{Los - 680, BallY, 0} - A.P) * Clamp(Flat(FVec{Los - 680, BallY, 0} - A.P) / 90, 0, 1);
			for (int D = LE; D <= RE; ++D)
			{
				const FVec Off = A.P - Agents[D].P;
				const double L = Flat(Off);
				if (Agents[D].Engaged < 0 && L < 330) Want = Want + Unit(Off) * ((330 - L) / 200);
			}
			return Want;
		}

		int AutoThrow(double& Power)
		{
			if (!CanThrow() || Time < 1.5) return -1;
			AutoRead -= Tick;
			if (AutoRead > 0) return -1;
			AutoRead = 0.15;
			double Rush = 1e9;
			for (int D = LE; D <= RE; ++D) if (Agents[D].Engaged < 0) Rush = std::min(Rush, Flat(Agents[D].P - Agents[QB].P));
			int Best = -1;
			double BestScore = -9;
			for (int I = 0; I < static_cast<int>(Targets.size()); ++I)
			{
				const int R = Targets[I];
				const double Range = Flat(Agents[R].P - Agents[QB].P);
				const double Flight = 0.45 + Range / 2300;
				const FVec At = Predict(R, Flight);
				const double Gain = (At.X - Los) / Yard;
				const double Margin = Window(R, Flight) + 0.12 * (Rand() - 0.5) - 0.40 * std::max(0.0, Flight - 1.0)
					+ (I == FirstRead && I % 3 == 0 ? (I ? 0.40 : 0.24) : 0); // outside throws are made into tighter windows
				// Each play has a first read; the rest of the field comes after it.
				if (I != FirstRead && Time < (FirstRead % 3 == 0 ? 3.1 : 2.6) && Rush > 300) continue;
				const double Score = Margin + Clamp(Gain, -4, 18) * 0.022;
				if (Score > BestScore) { BestScore = Score; Best = I; }
			}
			// More patient early, less when somebody is loose in the backfield.
			const double Need = Rush < 300 ? -0.25 : Time > 3.8 ? -0.12 : Time > 2.7 ? 0.06 : 0.14;
			if (BestScore < Need) return -1;
			const FVec Off = Agents[Targets[Best]].P - Agents[QB].P;
			Power = Off.X > 2600 ? 0.5 : 0.8;
			return Best;
		}

		/** Solves the throw against the real ball flight, including drag, to meet the receiver on the run. */
		void Release()
		{
			FAgent& A = Agents[QB];
			const FVec From = A.P + FVec{std::cos(A.Face) * 35, std::sin(A.Face) * 35, 205};
			const double MaxSpeed = 2550;
			FVec Velocity, Spot;
			double Flight = 0.25;
			for (; Flight < 3.6; Flight += 0.03)
			{
				Spot = Predict(Target, Flight);
				Spot.Z = 135;
				Velocity = Aim(From, Spot, Flight);
				if (Velocity.Length() <= MaxSpeed) break;
			}
			// Flight is now the hardest possible throw; touch takes pace off it.
			Flight = std::min(Flight * (1.75 - 0.72 * WindPower) + 0.05, 3.6);
			Spot = Predict(Target, Flight);
			Spot.Z = 135;
			// Misses grow with range, movement and a rusher in his face.
			const double Range = Flat(Spot - From);
			double Rush = 1e9;
			for (int D = OffenceCount; D < RoleCount; ++D) Rush = std::min(Rush, Flat(Agents[D].P - A.P));
			const double Spread = (12 + Range * 0.026) * (1 + Flat(A.V) / 600) * (Rush < 180 ? 1.7 : 1) * (1.5 - A.Skill * 0.6);
			Spot.X += Gauss() * Spread;
			Spot.Y += Gauss() * Spread;
			Spot.Z += Gauss() * Spread * 0.45;
			Velocity = Aim(From, Spot, Flight);
			Ball.Launch(From, Velocity, Random);
			Arrival = Spot;
			ArrivalTime = Time + Flight;
			ThrowTime = Time;
			Carrier = -1;
			WindUp = -1;
			bPassThrown = true;
			Events.push_back(EEvent::Throw);
		}

		static FVec Aim(const FVec& From, const FVec& To, double Flight)
		{
			FVec V = (To - From) * (1 / Flight);
			V.Z += 0.5 * FBallSim::Gravity * Flight;
			for (int I = 0; I < 4; ++I)
			{
				// Same equations as FBallSim, without the ground.
				FVec P = From, W = V;
				const double H = 1.0 / 120;
				double T = 0;
				for (; T + H <= Flight; T += H)
				{
					FVec Acc = W * (-FBallSim::DragPerCm * W.Length());
					Acc.Z -= FBallSim::Gravity;
					P = P + W * H + Acc * (0.5 * H * H);
					W = W + Acc * H;
				}
				P = P + W * (Flight - T);
				V = V + (To - P) * (1 / Flight);
			}
			return V;
		}

		void TrackBall(FAgent& A)
		{
			const double Left = std::max(ArrivalTime - Time, 0.05);
			const FVec D = Arrival - A.P;
			Steer(A, Unit(D) * std::min(A.Speed * 1.02, Flat(D) / Left), Tick);
			const FVec Eyes = Flat(A.V) > 250 ? A.V : Ball.Position - A.P;
			Turn(A, Bearing(Eyes), Tick);
			if (Left < 0.34 && A.Act == EAct::Move) Set(A, EAct::Catch);
		}

		void Runner(FAgent& A, const FInput& In)
		{
			if (!Upright(A)) { Slide(A); return; }
			if (A.Act == EAct::JumpCatch && A.P.Z > 0) { Slide(A, 0.995); return; }
			FVec Want{In.X, In.Y, 0};
			bool bSprint = In.bSprint;
			int Juke = In.Juke;
			const bool bJustCaught = A.Act == EAct::Catch || A.Act == EAct::JumpCatch;
			if (In.bAutoPlay || (Flat(Want) < 0.15 && bJustCaught))
			{
				// The runner turns upfield by himself until the stick is touched.
				Want = {1, 0, 0};
				bSprint = true;
				for (int D = OffenceCount; D < RoleCount; ++D)
				{
					const FAgent& Q = Agents[D];
					const FVec Off = A.P - Q.P;
					const double L = Flat(Off);
					if (Upright(Q) && L < 550 && Off.X < 150) Want.Y += (Off.Y >= 0 ? 1 : -1) * (550 - L) / 420;
					if (In.bAutoPlay && L < 210 && Upright(Q) && Off.X < 0 && Rand() < 0.05) Juke = Off.Y >= 0 ? 1 : -1;
				}
				if (A.P.Y > SidelineY - 250) Want.Y = std::min(Want.Y, -0.1);
				if (A.P.Y < -SidelineY + 250) Want.Y = std::max(Want.Y, 0.1);
				Want = Unit(Want);
			}
			if (Flat(Want) > 1) Want = Unit(Want);
			if (bJustCaught && A.ActTime > 0.55) Set(A, EAct::Move);
			if (A.Act == EAct::Juke && A.ActTime > 0.42) Set(A, EAct::Move);
			if (Juke && A.Act == EAct::Move && A.FreeUntil < Time)
			{
				Set(A, EAct::Juke);
				A.FreeUntil = Time + 1.3;
				const FVec Dir = Flat(A.V) > 60 ? Unit(A.V) : FVec{std::cos(A.Face), std::sin(A.Face), 0};
				A.V = A.V * 0.72 + FVec{-Dir.Y, Dir.X, 0} * (430.0 * Juke);
			}
			if (In.bDive && A.Act == EAct::Move && Flat(A.V) > 150)
			{
				Set(A, EAct::Dive);
				A.V = A.V + Unit(A.V) * 120;
				return;
			}
			Steer(A, Want * (A.Speed * (bSprint ? 1.0 : 0.80)), Tick);
			if (Flat(A.V) > 60) Turn(A, Bearing(A.V), Tick);
		}

		void Protect(FAgent& A)
		{
			if (bPassCaught || (Carrier == QB && Agents[QB].P.X > Los)) { LeadBlock(A); return; }
			static const int Man[5] = {LE, DT1, DT1, DT2, RE};
			int Rusher = Man[A.Role - LT];
			if (A.Role == OC)
			{
				// Help on whichever tackle is nearer, or on anyone who has come free.
				if (Flat(Agents[DT2].P - A.P) < Flat(Agents[DT1].P - A.P)) Rusher = DT2;
				for (int D = LE; D <= RE; ++D) if (Agents[D].FreeUntil > Time && Flat(Agents[D].P - A.P) < 260) Rusher = D;
			}
			const FAgent& D = Agents[Rusher];
			const FVec Home = Agents[QB].P;
			FVec Spot = D.P + Unit(Home - D.P) * 95;
			Spot.X = std::min(Spot.X, Los - 60);
			const FVec Off = Spot - A.P;
			Steer(A, Unit(Off) * std::min(A.Speed, Flat(Off) * 6), Tick);
			Turn(A, Bearing(D.P - A.P), Tick);
			Set(A, EAct::Move);
		}

		void LeadBlock(FAgent& A)
		{
			if (Carrier < 0) { Steer(A, {}, Tick); return; }
			const FVec Ballman = Agents[Carrier].P;
			int Best = -1;
			double BestCost = 1400;
			for (int D = OffenceCount; D < RoleCount; ++D)
			{
				const FAgent& Q = Agents[D];
				if (!Upright(Q) || Q.Engaged >= 0) continue;
				const double Cost = Flat(Q.P - A.P) + 0.5 * Flat(Q.P - Ballman);
				if (Cost < BestCost) { BestCost = Cost; Best = D; }
			}
			if (Best >= 0) Go(A, Agents[Best].P + Unit(Ballman - Agents[Best].P) * 70, 0.95, Tick);
			else Go(A, Ballman + FVec{600, 0, 0}, 0.7, Tick);
		}

		// ---- Blocks ----------------------------------------------------------------------------------------

		void Release(int Blocker)
		{
			FAgent& B = Agents[Blocker];
			if (B.Engaged < 0) return;
			FAgent& D = Agents[B.Engaged];
			B.Engaged = D.Engaged = -1;
			if (B.Act == EAct::Block) Set(B, EAct::Move);
			if (D.Act == EAct::Block) Set(D, EAct::Move);
		}

		void Engage()
		{
			for (int R = 0; R < OffenceCount; ++R)
			{
				FAgent& B = Agents[R];
				if (B.Engaged >= 0)
				{
					FAgent& D = Agents[B.Engaged];
					const FVec Goal = Carrier >= 0 ? Agents[Carrier].P : Arrival;
					D.ShedIn -= Tick;
					if (!Upright(B) || !Upright(D) || R == Carrier) { Release(R); continue; }
					if (D.ShedIn <= 0)
					{
						Release(R);
						D.FreeUntil = Time + 1.4;
						B.FreeUntil = Time + 0.8;
						// Rip past one shoulder.
						const FVec Dir = Unit(Goal - D.P);
						const double Side = Rand() < 0.5 ? -1 : 1;
						D.V = Dir * 230 + FVec{-Dir.Y, Dir.X, 0} * (Side * 260);
						Events.push_back(EEvent::Shed);
						continue;
					}
					// The pocket is squeezed slowly toward the quarterback.
					const double Push = 35 + 150 * std::max(0.0, D.Power - B.Power + 0.12) + 40 * std::sin(Time * 7 + R);
					const FVec Shove = Unit(Goal - D.P) * Push;
					const FVec Apart = B.P - D.P;
					const double Gap = Flat(Apart);
					const FVec Fix = Unit(Apart) * ((92 - Gap) * 4);
					B.V = Shove + Fix; D.V = Shove - Fix;
					B.P = B.P + B.V * Tick; D.P = D.P + D.V * Tick;
					Turn(B, Bearing(D.P - B.P), Tick); Turn(D, Bearing(B.P - D.P), Tick);
					Set(B, EAct::Block); Set(D, EAct::Block);
					continue;
				}
				const bool bLine = R >= LT && R <= RT;
				if (R == Carrier || R == QB || !Upright(B) || B.FreeUntil > Time) continue;
				if (!bLine && !bPassCaught) continue;
				for (int I = OffenceCount; I < RoleCount; ++I)
				{
					FAgent& D = Agents[I];
					if (D.Engaged >= 0 || !Upright(D) || D.FreeUntil > Time || Flat(D.P - B.P) > 112) continue;
					B.Engaged = I; D.Engaged = R;
					const double Edge = Clamp(1 + (B.Power - D.Power) * 1.5, 0.5, 1.5);
					D.ShedIn = bPassCaught ? 0.5 + Rand() * 1.1 : (1.7 - 1.9 * std::log(1 - 0.97 * Rand())) * Edge;
					break;
				}
			}
		}

		// ---- Defence ---------------------------------------------------------------------------------------

		static int ManFor(int Role)
		{
			switch (Role)
			{
			case CB1: return WRX;
			case NB: return SLOT;
			case CB2: return WRZ;
			case LB1: return RB;
			case LB2: return TE;
			default: return -1;
			}
		}

		void Defence()
		{
			const bool bRun = bPassCaught || (Carrier == QB && Agents[QB].P.X > Los - 40);
			for (int R = OffenceCount; R < RoleCount; ++R)
			{
				FAgent& A = Agents[R];
				if (!Recover(A) || A.Engaged >= 0) continue;
				if (R == Carrier) { Steer(A, {}, Tick); continue; }
				if (bRun && Carrier >= 0) { Pursue(A); continue; }
				if (R <= RE) { Rush(A); continue; }
				if (bPassThrown) { BreakOnBall(A); continue; }
				if (ManFor(R) >= 0) Cover(A, ManFor(R));
				else Deep(A);
			}
		}

		void Rush(FAgent& A)
		{
			if (Carrier < 0) { Go(A, Arrival, 0.6, Tick); return; }
			const FAgent& Q = Agents[Carrier == OC ? QB : Carrier];
			// Ends rush the outside shoulder so that he cannot simply walk out of the pocket.
			const double Wide = A.Role == LE ? -110 : A.Role == RE ? 110 : 0;
			const double Far = Clamp(Flat(Q.P - A.P) / 500, 0, 1);
			Go(A, Q.P + Q.V * 0.2 + FVec{0, Wide * Far, 0}, 1, Tick);
		}

		void Cover(FAgent& A, int Man)
		{
			// He reacts to what the receiver was doing a moment ago.
			const int Lag = static_cast<int>(Clamp((0.46 - 0.20 * A.Skill) / Tick, 0, HistoryLength - 1));
			const FVec P = History[Man][Lag * 2], V = History[Man][Lag * 2 + 1];
			const FVec Now = P + V * (Lag * Tick);
			const double Depth = Now.X - Los;
			const double Cushion = Man == RB || Man == TE ? 130 : Clamp(560 - 0.62 * Depth, 90, 560);
			FVec Spot = Now + FVec{Cushion, 0, 0};
			Spot.Y += (Now.Y > BallY ? -1 : 1) * 45; // inside leverage
			FVec Want = V + (Spot - A.P) * 2.6;
			if (Man == KeyOn && KeyLevel > 0 && Time > 0.5)
			{
				// Seen this one before: jump the throwing lane instead of trailing.
				const FVec Next = Predict(Man, 0.13 * KeyLevel);
				const FVec Lane = Next + Unit(Agents[QB].P - Next) * 55;
				Want = Agents[Man].V + (Lane - A.P) * (2.0 + KeyLevel);
			}
			const bool bPedal = A.P.X - Now.X > 170 && Man != RB;
			const double Top = bPedal ? A.Speed * 0.66 : A.Speed;
			if (Flat(Want) > Top) Want = Unit(Want) * Top;
			Steer(A, Want, Tick);
			Turn(A, bPedal || Flat(A.V) < 120 ? Bearing(Now - A.P) : Bearing(A.V), Tick);
		}

		void Deep(FAgent& A)
		{
			const bool bLeft = A.Role == FS;
			FVec Worst{Los + 700, BallY * 0.35 + (bLeft ? -700 : 700), 0};
			for (int R : Targets)
			{
				const FVec& P = Agents[R].P;
				if ((P.Y < 0) == bLeft && P.X > Worst.X) Worst = P + Agents[R].V * 0.25;
			}
			FVec Spot{std::max(Worst.X + 560, Los + 1350), Clamp(0.30 * (bLeft ? -720 : 720) + 0.70 * Worst.Y, -1700, 1700), 0};
			Spot.X = std::min(Spot.X, EndLineX - 120);
			const FVec Want = (Spot - A.P) * 1.8;
			const bool bPedal = Worst.X < A.P.X - 320;
			Steer(A, Flat(Want) > A.Speed * (bPedal ? .7 : 1) ? Unit(Want) * (A.Speed * (bPedal ? .7 : 1)) : Want, Tick);
			Turn(A, bPedal || Flat(A.V) < 150 ? Bearing(Agents[QB].P - A.P) : Bearing(A.V), Tick);
		}

		void BreakOnBall(FAgent& A)
		{
			const bool bMine = ManFor(A.Role) == Target;
			const double Left = std::max(ArrivalTime - Time, 0.05);
			const bool bKeyed = bMine && Target == KeyOn && KeyLevel > 0;
			const double React = bKeyed ? 0 : bMine ? 0.12 : 0.22;
			if (Ball.State == EBallState::InAir && ThrownFor() < React)
			{
				if (ManFor(A.Role) >= 0) Cover(A, ManFor(A.Role)); else Deep(A);
				return;
			}
			// Take away the catch point, coming from the goal-line side.
			const FVec Spot = Arrival + (bKeyed ? Unit(Ball.Position - Arrival) * (30.0 * KeyLevel) : FVec{bMine ? 35.0 : 60.0, 0, 0});
			const FVec D = Spot - A.P;
			const double Pace = bMine || Flat(D) < 1200 ? 1 : 0.75;
			Steer(A, Unit(D) * std::min(A.Speed * Pace, std::max(Flat(D) / Left, 200.0)), Tick);
			Turn(A, Flat(A.V) > 150 ? Bearing(A.V) : Bearing(Ball.Position - A.P), Tick);
		}
		double ThrownFor() const { return Time - ThrowTime; }

		void Pursue(FAgent& A)
		{
			const FAgent& C = Agents[Carrier];
			// Run to where he will be, not where he is.
			const FVec Off = C.P - A.P;
			const double Reach = Flat(Off);
			double T = Reach / A.Speed;
			for (int I = 0; I < 4; ++I) T = Flat(C.P + C.V * T - A.P) / A.Speed;
			T = Clamp(T, 0, 2.2);
			FVec Spot = C.P + C.V * (T * 0.92);
			Spot.Y = Clamp(Spot.Y, -SidelineY + 30, SidelineY - 30);
			// Deep men keep the play in front of them until help arrives.
			if (A.Role >= FS && Reach > 700 && A.P.X > C.P.X) Spot.X = std::max(Spot.X, C.P.X + 350);
			Go(A, Spot, 1, Tick);
		}

		// ---- Contact ---------------------------------------------------------------------------------------

		/** False while a player is on the ground or off balance. */
		bool Recover(FAgent& A)
		{
			switch (A.Act)
			{
			case EAct::Stumble:
				Slide(A, 0.965);
				if (A.ActTime > 1.0) Set(A, EAct::GetUp);
				return false;
			case EAct::Tackling: Slide(A, 0.93); if (A.ActTime > 1.6) Set(A, EAct::GetUp); return false;
			case EAct::Tackled: case EAct::Dive: Slide(A, 0.95); if (A.ActTime > 1.6) Set(A, EAct::GetUp); return false;
			case EAct::GetUp: A.V = {}; if (A.ActTime > 1.5) Set(A, EAct::Move); return false;
			case EAct::Down: A.V = {}; return false;
			case EAct::Catch: case EAct::JumpCatch:
				if (A.Role != Carrier && A.ActTime > 0.8 && A.P.Z <= 0) Set(A, EAct::Move);
				return true;
			case EAct::Throw: if (A.ActTime > 0.9) Set(A, EAct::Move); return true;
			default: return true;
			}
		}

		static void Slide(FAgent& A, double Keep = 0.94)
		{
			A.V = A.V * Keep;
			A.P.X += A.V.X * Tick;
			A.P.Y += A.V.Y * Tick;
		}

		void Physics()
		{
			for (auto& A : Agents)
			{
				if (A.P.Z > 0 || A.V.Z > 0)
				{
					A.P.Z += A.V.Z * Tick;
					A.V.Z -= FBallSim::Gravity * Tick;
					if (A.P.Z <= 0) { A.P.Z = 0; A.V.Z = 0; }
				}
				const double Bx = ApronX - 60, By = ApronY - 60;
				A.P.X = Clamp(A.P.X, -Bx, Bx);
				A.P.Y = Clamp(A.P.Y, -By, By);
			}
			// Bodies do not overlap.
			for (int I = 0; I < RoleCount; ++I)
				for (int J = I + 1; J < RoleCount; ++J)
				{
					FAgent& A = Agents[I]; FAgent& B = Agents[J];
					if (!Upright(A) || !Upright(B) || A.Engaged == J) continue;
					const FVec D = B.P - A.P;
					const double L = Flat(D);
					if (L >= 62 || L < 1e-3) continue;
					const FVec Push = Unit(D) * ((62 - L) * 0.25);
					A.P.X -= Push.X; A.P.Y -= Push.Y; B.P.X += Push.X; B.P.Y += Push.Y;
				}
		}

		void Tackles()
		{
			if (Carrier == OC) return;
			FAgent& C = Agents[Carrier];
			if (!C.bOffence) return;
			if (C.Act == EAct::Tackled || C.Act == EAct::Dive)
			{
				if (C.ActTime > (C.Act == EAct::Dive ? 0.50 : 0.42)) { SpotX = C.P.X; SpotY = C.P.Y; End(DownedResult()); }
				return;
			}
			int Near = 0;
			for (int D = OffenceCount; D < RoleCount; ++D) if (Upright(Agents[D]) && Flat(Agents[D].P - C.P) < 170) ++Near;
			for (int I = OffenceCount; I < RoleCount; ++I)
			{
				FAgent& D = Agents[I];
				if (!Upright(D) || D.NextTackle > Time) continue;
				const FVec Off = C.P - D.P;
				const double L = Flat(Off);
				const bool bHeld = D.Engaged >= 0;
				// From behind he has to leave his feet.
				const bool bDive = !bHeld && L > 105 && L < 205 && Dot(D.V, Unit(Off)) > 480 && Dot(Unit(D.V), Unit(C.V)) > 0.3 && Rand() < 0.045;
				if (L > (bHeld ? 80 : 102) && !bDive) continue;
				double Chance = 0.95 + 0.25 * (D.Power - C.Power) + 0.18 * (Near - 1);
				if (C.Act == EAct::Juke) Chance -= 0.55;
				if (bDive) Chance -= 0.15;
				if (bHeld) Chance *= 0.3;
				if (Carrier == QB && C.P.X < Los) Chance += 0.12;
				D.NextTackle = Time + 1.1;
				if (Rand() < Chance)
				{
					if (bHeld) Release(D.Engaged);
					Set(C, EAct::Tackled);
					Set(D, EAct::Tackling);
					const FVec Both = C.V * 0.55 + D.V * 0.40;
					C.V = Both; D.V = Both + Unit(Off) * std::max(0.0, (L - 45) * 1.6);
					if (Flat(D.V) > 1000) D.V = Unit(D.V) * 1000;
					C.V.Z = D.V.Z = 0;
					C.P.Z = 0;
					WindUp = -1;
					Events.push_back(EEvent::Hit);
					return;
				}
				if (bHeld) continue;
				Events.push_back(EEvent::MissedTackle);
				C.V = C.V * 0.74;
				Set(D, EAct::Stumble);
			}
		}

		void Pass()
		{
			Ball.Advance(Tick);
			const FVec B = Ball.Position;
			if (Ball.State != EBallState::InAir)
			{
				SpotX = Los; SpotY = BallY;
				End(EResult::Incomplete);
				return;
			}
			if (bTipped) return;
			// Leave the ground for a ball that will otherwise sail over.
			int Best = -1;
			double BestReach = 1e9;
			for (int I = 0; I < RoleCount; ++I)
			{
				FAgent& A = Agents[I];
				const bool bEligible = A.bOffence ? (I == RB || I >= WRX) : A.Engaged < 0 && I > RE;
				if (!bEligible || !Upright(A) || A.bTriedCatch) continue;
				// When does it pass him, and how high?
				const FVec Rel = B - A.P, Speed = Ball.Velocity - A.V;
				const double When = -Dot(Rel, Speed) / std::max(Dot(Speed, Speed), 1.0);
				const double High = B.Z + Ball.Velocity.Z * When - 0.5 * FBallSim::Gravity * When * When;
				if (A.P.Z <= 0 && When > 0.10 && When < 0.26 && Flat(Rel + Speed * When) < 95 && High > 215 && High < 300)
				{
					A.V.Z = 330;
					A.P.Z = 0.01;
					Set(A, EAct::JumpCatch);
					Events.push_back(EEvent::Jump);
				}
				const FVec Chest = A.P + FVec{std::cos(A.Face) * 25, std::sin(A.Face) * 25, 0};
				double Reach = Flat(B - Chest);
				// Wait for the ball to come in, rather than snatching at it from full stretch.
				if (A.bOffence && When > Tick && Reach > 38) continue;
				if (Reach > (A.bOffence ? 92 : 78) || B.Z < A.P.Z + 25 || B.Z > A.P.Z + 238) continue;
				if (A.bOffence) Reach -= 30; // he knows where the ball is going
				if (Reach < BestReach) { BestReach = Reach; Best = I; }
			}
			if (Best < 0) return;
			FAgent& A = Agents[Best];
			A.bTriedCatch = true;
			if (A.bOffence)
			{
				double Rival = 1e9;
				for (int D = OffenceCount; D < RoleCount; ++D) if (Upright(Agents[D])) Rival = std::min(Rival, Flat(Agents[D].P - A.P));
				double Chance = 0.975 - (1 - A.Hands) * 0.55;
				if (Rival < 130) Chance -= 0.10 + 0.40 * (1 - Rival / 130);
				Chance -= Clamp((BestReach + 30 - 45) / 47, 0, 1) * 0.22;      // full stretch
				Chance -= Clamp((Ball.Velocity.Length() - 1900) / 800, 0, 1) * 0.08;
				if (A.Act == EAct::JumpCatch) Chance -= 0.08;
				CatchChance = Clamp(Chance, 0, 1);
				if (Rand() < Chance)
				{
					Carrier = Best;
					bPassCaught = true;
					Ball.Hold();
					if (A.Act != EAct::JumpCatch) { A.Act = EAct::Catch; }
					A.ActTime = std::min(A.ActTime, 0.3);
					A.V = A.V * 0.9;
					Events.push_back(EEvent::Catch);
					return;
				}
				Tip(Rival < 130 ? EEvent::BreakUp : EEvent::Drop);
				return;
			}
			const double Roll = Rand();
			if (Roll < 0.16 * A.Skill + 0.02)
			{
				Carrier = Best;
				Ball.Hold();
				if (A.Act != EAct::JumpCatch) Set(A, EAct::Catch);
				SpotX = A.P.X; SpotY = A.P.Y;
				Events.push_back(EEvent::Interception);
				End(EResult::Intercepted); // no returns yet: the play is over at the catch
				return;
			}
			if (Roll < 0.60) Tip(EEvent::BreakUp);
		}

		bool bTipped = false;
		double CatchChance = 0;
		void Tip(EEvent Why)
		{
			bTipped = true;
			Ball.Velocity = Ball.Velocity * 0.22 + FVec{Gauss() * 160, Gauss() * 160, 180 + Rand() * 160};
			Events.push_back(Why);
		}

		EResult DownedResult() const
		{
			if (Carrier == QB && !bPassThrown && SpotX < Los) return SpotX <= -GoalLineX ? EResult::Safety : EResult::Sack;
			if (SpotX <= -GoalLineX) return EResult::Safety;
			return EResult::Tackled;
		}

		void Boundaries()
		{
			const FAgent& C = Agents[Carrier];
			if (!C.bOffence) return;
			const EZone Zone = ClassifyPosition(C.P.X, C.P.Y);
			// The ball is carried about a foot in front of him.
			if (Zone != EZone::OutOfBounds && C.P.X + 30 * std::cos(C.Face) >= GoalLineX) { SpotX = GoalLineX; SpotY = C.P.Y; End(EResult::Touchdown); }
			else if (Zone == EZone::OutOfBounds)
			{
				SpotX = C.P.X; SpotY = C.P.Y;
				End(SpotX <= -GoalLineX ? EResult::Safety : EResult::OutOfBounds);
			}
		}

		void End(EResult Why)
		{
			Phase = EPhase::Dead;
			Result = Why;
			DeadTime = 0;
			bTipped = false;
			for (int R = 0; R < OffenceCount; ++R) Release(R);
			Events.push_back(EEvent::PlayDead);
			if (Why == EResult::Touchdown) Set(Agents[Carrier], EAct::Celebrate);
		}

		void AfterPlay()
		{
			for (auto& A : Agents)
			{
				if (A.Act == EAct::Celebrate && &A == &Agents[std::max(Carrier, 0)]) { Steer(A, DeadTime < 0.7 ? Unit(A.V) * 250 : FVec{}, Tick); continue; }
				if (!Recover(A)) continue;
				if (Result == EResult::Touchdown)
				{
					// Teammates mob the scorer; the defence trudges away.
					const FAgent& C = Agents[Carrier];
					if (!A.bOffence) { const FVec Off = A.P - C.P; if (Flat(Off) < 900) Go(A, A.P + Unit(Off) * 300 + FVec{-250, 0, 0}, 0.27, Tick); else Steer(A, {}, Tick); }
					else if (Flat(C.P - A.P) > 150) Go(A, C.P, A.Role >= LT && A.Role <= RT ? 0.6 : 0.7, Tick);
					else { Steer(A, {}, Tick); Turn(A, Bearing(C.P - A.P), Tick); Set(A, EAct::Celebrate); }
					continue;
				}
				Steer(A, DeadTime < 0.6 ? Unit(A.V) * 220 : FVec{}, Tick);
				if (A.Act == EAct::Juke || A.Act == EAct::Block) Set(A, EAct::Move);
			}
			Physics();
			if (Carrier < 0) Ball.Advance(Tick);
			else Ball.Position = Agents[Carrier].P + FVec{0, 0, 110};
		}
	};

	/** Score, downs and clock around the play. The user has the ball on every drive in this version. */
	class FGame
	{
	public:
		FPlaySim Play;
		int Score[2] = {0, 0};      // user, opponent
		int Quarter = 1, Down = 1, Drive = 1;
		double Clock = 180, QuarterLength = 180;
		double Los = -25 * Yard, Side = 0, FirstDownX = -15 * Yard;
		bool bClockRuns = false, bOver = false;
		double Gain = 0;            // yards on the last play
		bool bFirstDown = false, bTurnoverOnDowns = false;

		void Start(double SecondsPerQuarter, std::uint32_t Seed)
		{
			*this = FGame();
			Clock = QuarterLength = SecondsPerQuarter;
			SeedBase = Seed;
			Line();
		}

		void Advance(double Dt, const FInput& Input)
		{
			if (bOver) { Play.Events.clear(); return; }
			const EPhase Was = Play.Phase;
			Play.Advance(Dt, Input);
			if (Play.Phase == EPhase::Live) bClockRuns = true;
			if (bClockRuns) Clock = std::max(0.0, Clock - Dt);
			if (Was == EPhase::Live && Play.Phase == EPhase::Dead) Settle();
		}

		/** Distance to go in yards. */
		double ToGo() const { return (FirstDownX - Los) / Yard; }
		bool GoalToGo() const { return FirstDownX >= GoalLineX - 1; }

		/** Line up again. Call once the play is dead and has been shown. */
		void Next()
		{
			if (bOver || Play.Phase != EPhase::Dead) return;
			if (bClockRuns) Clock = std::max(0.0, Clock - 12); // the huddle nobody wants to watch
			if (Clock <= 0)
			{
				if (Quarter >= 4) { bOver = true; return; }
				++Quarter;
				Clock = QuarterLength;
				bClockRuns = false;
			}
			Line();
		}

	private:
		std::uint32_t SeedBase = 1, PlayCount = 0;

		void Line() { Play.Setup(Los, Side, SeedBase + ++PlayCount * 7919u); }

		void NewDrive()
		{
			++Drive;
			Los = -25 * Yard; Side = 0; Down = 1;
			FirstDownX = Los + 10 * Yard;
			bClockRuns = false;
		}

		void Settle()
		{
			bFirstDown = bTurnoverOnDowns = false;
			const EResult R = Play.Result;
			// Throw to the same man twice running and his defender starts to expect it.
			if (Play.bPassThrown)
			{
				if (Play.Target == Play.KeyOn) Play.KeyLevel = std::min(Play.KeyLevel + 1, 3);
				else { Play.KeyOn = Play.Target; Play.KeyLevel = 0; }
			}
			const double Spot = Clamp01(Play.SpotX);
			Gain = R == EResult::Incomplete || R == EResult::Intercepted ? 0 : (Spot - Los) / Yard;
			bClockRuns = R == EResult::Tackled || R == EResult::Sack;
			switch (R)
			{
			case EResult::Touchdown: Score[0] += 6; NewDrive(); return;
			case EResult::Safety: Score[1] += 2; NewDrive(); return;
			case EResult::Intercepted: NewDrive(); return;
			case EResult::Incomplete: break;
			default: Los = Spot; Side = Play.SpotY; break;
			}
			if (Los >= FirstDownX)
			{
				bFirstDown = true;
				Down = 1;
				FirstDownX = std::min(Los + 10 * Yard, GoalLineX);
			}
			else if (++Down > 4)
			{
				bTurnoverOnDowns = true;
				NewDrive();
			}
		}
		/** A live spot is always between the goal lines. */
		static double Clamp01(double X) { return std::min(std::max(X, -GoalLineX + 20), GoalLineX - 20); }
	};
}
