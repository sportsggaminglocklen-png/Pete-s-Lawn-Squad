// Engine-independent football flight, bounce and roll. Units: cm, seconds. Turf is Z = 0.
#pragma once

#include "Core/FieldLayout.h"

#include <cmath>
#include <cstdint>

namespace Gridiron
{
	struct FVec
	{
		double X = 0, Y = 0, Z = 0;
		FVec operator+(const FVec& O) const { return {X + O.X, Y + O.Y, Z + O.Z}; }
		FVec operator-(const FVec& O) const { return {X - O.X, Y - O.Y, Z - O.Z}; }
		FVec operator*(double S) const { return {X * S, Y * S, Z * S}; }
		double Length() const { return std::sqrt(X * X + Y * Y + Z * Z); }
		double Length2D() const { return std::sqrt(X * X + Y * Y); }
	};

	enum class EBallState
	{
		Held,    // position is owned by the carrier
		InAir,   // thrown, has not touched the ground
		Loose,   // has touched the ground and is still moving
		AtRest
	};

	class FBallSim
	{
	public:
		static constexpr double Radius = 8.5;         // short axis
		static constexpr double Gravity = 980.665;
		static constexpr double DragPerCm = 6.6e-5;   // tight spiral: Cd 0.2, 415 g
		static constexpr double Restitution = 0.5;
		static constexpr double BounceGrip = 0.7;     // horizontal speed kept per bounce
		static constexpr double RollDecel = 350.0;
		static constexpr double Step = 1.0 / 240.0;

		FVec Position;
		FVec Velocity;
		EBallState State = EBallState::Held;

		void Hold()
		{
			State = EBallState::Held;
			Velocity = {};
			Accumulator = 0;
		}

		/** Seed makes the awkward bounces of a pointed ball repeatable. */
		void Launch(const FVec& From, const FVec& InitialVelocity, std::uint32_t Seed)
		{
			Position = From;
			Position.Z = std::max(Position.Z, Radius);
			Velocity = InitialVelocity;
			State = EBallState::InAir;
			Random = Seed;
			Accumulator = 0;
		}

		/** Fixed substeps: the flight is the same at any frame rate. */
		void Advance(double DeltaSeconds)
		{
			// A long hitch should slow the ball, not freeze the game.
			Accumulator += std::min(std::max(DeltaSeconds, 0.0), 0.25);
			while (Accumulator >= Step)
			{
				Accumulator -= Step;
				if (State == EBallState::InAir || State == EBallState::Loose) SubStep();
			}
		}

		/** Catching is a later stage, so a pass in the air cannot be collected yet. */
		bool CanBePickedUp() const { return State == EBallState::Loose || State == EBallState::AtRest; }

	private:
		double Accumulator = 0;
		std::uint32_t Random = 0;

		/** Uniform in [-1, 1). */
		double NextRandom()
		{
			Random = Random * 1664525u + 1013904223u;
			return (Random >> 8) / 8388608.0 - 1.0;
		}

		void SubStep()
		{
			const bool bRolling = State == EBallState::Loose && Position.Z <= Radius && Velocity.Z == 0;
			if (bRolling)
			{
				const double Speed = Velocity.Length2D();
				const double NewSpeed = Speed - RollDecel * Step;
				if (NewSpeed <= 0)
				{
					Velocity = {};
					State = EBallState::AtRest;
					return;
				}
				Velocity = Velocity * (NewSpeed / Speed);
				Position = Position + Velocity * Step;
			}
			else
			{
				FVec Accel = Velocity * (-DragPerCm * Velocity.Length());
				Accel.Z -= Gravity;
				Position = Position + Velocity * Step + Accel * (0.5 * Step * Step);
				Velocity = Velocity + Accel * Step;
				if (Position.Z <= Radius && Velocity.Z < 0) Bounce();
			}
			StopAtEdge(Position.X, Velocity.X, ApronX);
			StopAtEdge(Position.Y, Velocity.Y, ApronY);
		}

		void Bounce()
		{
			Position.Z = Radius;
			State = EBallState::Loose;
			const double Impact = -Velocity.Z;
			Velocity.X *= BounceGrip;
			Velocity.Y *= BounceGrip;
			if (Impact < 120)
			{
				Velocity.Z = 0; // too slow to leave the turf again
				return;
			}
			// A pointed ball kicks off in an unpredictable direction.
			Velocity.X += Impact * 0.2 * NextRandom();
			Velocity.Y += Impact * 0.2 * NextRandom();
			Velocity.Z = Impact * Restitution * (1.0 + 0.3 * NextRandom());
		}

		static void StopAtEdge(double& P, double& V, double Limit)
		{
			const double Max = Limit - Radius;
			if (std::abs(P) > Max)
			{
				P = P > 0 ? Max : -Max;
				V = -0.3 * V;
			}
		}
	};

	/** Velocity for a throw along a flat facing direction, carrying the thrower's own momentum. */
	inline FVec ThrowVelocity(double DirX, double DirY, double Speed, double LoftDegrees, const FVec& Carrier)
	{
		const double Loft = LoftDegrees * 3.14159265358979323846 / 180.0;
		const double Len = std::sqrt(DirX * DirX + DirY * DirY);
		const double Flat = Len > 0 ? Speed * std::cos(Loft) / Len : 0;
		return {DirX * Flat + Carrier.X, DirY * Flat + Carrier.Y, Speed * std::sin(Loft)};
	}
}
