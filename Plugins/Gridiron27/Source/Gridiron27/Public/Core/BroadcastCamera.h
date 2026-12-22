// Engine-independent third-person broadcast camera: raised, behind the offence, looking downfield (+X).
#pragma once

#include "Core/BallSim.h"

namespace Gridiron
{
	struct FCameraTuning
	{
		double Distance = 1450;     // behind the player
		double Height = 650;
		double LookAhead = 900;     // aim point in front of the player
		double AimHeight = 100;
		double LeadSeconds = 0.25;  // drift toward where the player is running
		double SidewaysFollow = 0.8; // camera leans in from the sideline when below 1
		double Smoothing = 5.0;     // higher catches up faster
		double FieldOfView = 60;    // horizontal, degrees
	};

	struct FCameraPose
	{
		FVec Position;
		FVec LookAt;
	};

	class FBroadcastCamera
	{
	public:
		FCameraTuning Tuning;

		/** Forget the smoothed position; the next Update cuts straight to the player. */
		void Cut() { bHasFocus = false; }

		FCameraPose Update(const FVec& Player, const FVec& PlayerVelocity, double DeltaSeconds)
		{
			const FVec Offset = PlayerVelocity * Tuning.LeadSeconds;
			// Height is ignored so that jumps and dives do not bob the shot.
			const FVec Goal{Player.X + Offset.X, Player.Y + Offset.Y, 0};
			if (!bHasFocus)
			{
				Focus = Goal;
				bHasFocus = true;
			}
			else
			{
				Focus = Focus + (Goal - Focus) * (1.0 - std::exp(-Tuning.Smoothing * std::max(DeltaSeconds, 0.0)));
			}
			return {
				{Focus.X - Tuning.Distance, Focus.Y * Tuning.SidewaysFollow, Tuning.Height},
				{Focus.X + Tuning.LookAhead, Focus.Y, Tuning.AimHeight}};
		}

	private:
		FVec Focus;
		bool bHasFocus = false;
	};
}
