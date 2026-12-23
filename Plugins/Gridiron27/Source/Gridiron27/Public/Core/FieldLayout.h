// Engine-independent (no Unreal includes) so it can be tested with any C++ compiler; see /Tests.
// Units: centimetres. Axes match Unreal: +X downfield, +Y right, +Z up. Origin: midfield, on the turf.
#pragma once

#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

namespace Gridiron
{
	constexpr double Inch = 2.54;
	constexpr double Foot = 30.48;
	constexpr double Yard = 91.44;

	// Regulation professional dimensions.
	constexpr double GoalLineX = 50.0 * Yard;
	constexpr double EndLineX = 60.0 * Yard;
	constexpr double SidelineY = 80.0 * Foot;
	constexpr double HashY = 9.25 * Foot; // hash rows are 18' 6" apart
	constexpr double BorderWidth = 6.0 * Foot;
	constexpr double ApronWidth = 12.0 * Yard;
	constexpr double ApronX = EndLineX + ApronWidth; // edge of the playable surface
	constexpr double ApronY = SidelineY + ApronWidth;

	constexpr double CrossbarHeight = 10.0 * Foot;
	constexpr double UprightTop = 35.0 * Foot;
	constexpr double GoalPostHalfWidth = 9.25 * Foot;

	enum class EPaint
	{
		Apron,
		TurfA,
		TurfB,
		EndZoneNear, // -X end
		EndZoneFar,  // +X end
		White,
		Count
	};

	/** A flat axis-aligned rectangle painted on the ground. X0 < X1 and Y0 < Y1. */
	struct FPaintRect
	{
		double X0, Y0, X1, Y1;
		EPaint Paint;
	};

	namespace Detail
	{
		inline void Add(std::vector<FPaintRect>& Out, double Xa, double Ya, double Xb, double Yb, EPaint Paint)
		{
			Out.push_back({std::min(Xa, Xb), std::min(Ya, Yb), std::max(Xa, Xb), std::max(Ya, Yb), Paint});
		}

		/**
		 * One block digit, 4' x 6'. (Left, Bottom) are offsets in the reader's own frame, where the reader
		 * stands on the sideline given by Side (+1 right, -1 left) facing the middle of the field.
		 */
		inline void AddDigit(std::vector<FPaintRect>& Out, int Digit, double LineX, double Left, int Side)
		{
			constexpr double W = 4.0 * Foot, H = 6.0 * Foot, T = 0.9 * Foot;
			constexpr double Bottom = 12.0 * Yard; // distance from the sideline to the foot of the number
			auto Bar = [&](double U0, double V0, double U1, double V1)
			{
				// Facing -Y a reader's right is +X; facing +Y it is -X.
				Add(Out, LineX + Side * (Left + U0), Side * (SidelineY - Bottom - V0),
					LineX + Side * (Left + U1), Side * (SidelineY - Bottom - V1), EPaint::White);
			};
			if (Digit == 1)
			{
				Bar((W - T) / 2, 0, (W + T) / 2, H);
				return;
			}
			// Seven segments: top, upper-left, upper-right, middle, lower-left, lower-right, bottom.
			static const char* const Segments[10] = {
				"1110111", "", "1011101", "1011011", "0111010", "1101011", "1101111", "1010010", "1111111", "1111011"};
			const char* S = Segments[Digit];
			const double Mid = H / 2;
			if (S[0] == '1') Bar(0, H - T, W, H);
			if (S[1] == '1') Bar(0, Mid, T, H);
			if (S[2] == '1') Bar(W - T, Mid, W, H);
			if (S[3] == '1') Bar(0, Mid - T / 2, W, Mid + T / 2);
			if (S[4] == '1') Bar(0, 0, T, Mid);
			if (S[5] == '1') Bar(W - T, 0, W, Mid);
			if (S[6] == '1') Bar(0, 0, W, T);
		}
	}

	/** Every painted area. White is always layered above the turf colours. A renderer with its own numerals can leave the block ones out. */
	inline std::vector<FPaintRect> BuildFieldLayout(bool bBlockNumerals = true)
	{
		using Detail::Add;
		std::vector<FPaintRect> Out;

		// Surround, drawn as a frame so that no two ground colours overlap.
		Add(Out, -ApronX, -ApronY, ApronX, -SidelineY, EPaint::Apron);
		Add(Out, -ApronX, SidelineY, ApronX, ApronY, EPaint::Apron);
		Add(Out, -ApronX, -SidelineY, -EndLineX, SidelineY, EPaint::Apron);
		Add(Out, EndLineX, -SidelineY, ApronX, SidelineY, EPaint::Apron);

		Add(Out, -EndLineX, -SidelineY, -GoalLineX, SidelineY, EPaint::EndZoneNear);
		Add(Out, GoalLineX, -SidelineY, EndLineX, SidelineY, EPaint::EndZoneFar);
		for (int Band = 0; Band < 10; ++Band)
		{
			Add(Out, (-50 + Band * 10) * Yard, -SidelineY, (-40 + Band * 10) * Yard, SidelineY,
				Band % 2 ? EPaint::TurfB : EPaint::TurfA);
		}

		// Out-of-bounds border.
		const double Bx = EndLineX + BorderWidth, By = SidelineY + BorderWidth;
		Add(Out, -Bx, -By, Bx, -SidelineY, EPaint::White);
		Add(Out, -Bx, SidelineY, Bx, By, EPaint::White);
		Add(Out, -Bx, -SidelineY, -EndLineX, SidelineY, EPaint::White);
		Add(Out, EndLineX, -SidelineY, Bx, SidelineY, EPaint::White);

		// Goal lines: 8" wide, lying in the end zone.
		for (int End : {-1, 1})
		{
			Add(Out, End * GoalLineX, -SidelineY, End * (GoalLineX + 8 * Inch), SidelineY, EPaint::White);
		}

		// Yard lines every 5, short marks on every other yard.
		constexpr double HalfLine = 2.0 * Inch, Tick = 2.0 * Foot, SideGap = 4.0 * Inch;
		for (int Y = -49; Y <= 49; ++Y)
		{
			const double X = Y * Yard;
			if (Y % 5 == 0)
			{
				Add(Out, X - HalfLine, -SidelineY + SideGap, X + HalfLine, SidelineY - SideGap, EPaint::White);
				continue;
			}
			for (int Side : {-1, 1})
			{
				Add(Out, X - HalfLine, Side * HashY, X + HalfLine, Side * (HashY + Tick), EPaint::White);
				Add(Out, X - HalfLine, Side * (SidelineY - SideGap), X + HalfLine, Side * (SidelineY - SideGap - Tick), EPaint::White);
			}
		}

		// Yard numbers, readable from each sideline: tens digit on the reader's left of the line.
		for (int Y = -40; bBlockNumerals && Y <= 40; Y += 10)
		{
			constexpr double Gap = 1.0 * Foot, W = 4.0 * Foot;
			for (int Side : {-1, 1})
			{
				Detail::AddDigit(Out, (50 - std::abs(Y)) / 10, Y * Yard, -Gap - W, Side);
				Detail::AddDigit(Out, 0, Y * Yard, Gap, Side);
			}
		}
		return Out;
	}

	enum class EZone { InPlay, EndZoneNear, EndZoneFar, OutOfBounds };

	/** Touching a sideline or end line is out; touching the goal line is in the end zone. */
	inline EZone ClassifyPosition(double X, double Y)
	{
		if (std::abs(X) >= EndLineX || std::abs(Y) >= SidelineY) return EZone::OutOfBounds;
		if (X >= GoalLineX) return EZone::EndZoneFar;
		if (X <= -GoalLineX) return EZone::EndZoneNear;
		return EZone::InPlay;
	}

	/** Spot as a commentator would say it, for an offence attacking +X. */
	inline std::string DescribeSpot(double X, double Y)
	{
		switch (ClassifyPosition(X, Y))
		{
		case EZone::OutOfBounds: return "OUT OF BOUNDS";
		case EZone::EndZoneNear: return "OWN END ZONE";
		case EZone::EndZoneFar: return "OPPONENT END ZONE";
		default: break;
		}
		const int FromMid = static_cast<int>(std::lround(X / Yard));
		if (FromMid == 0) return "MIDFIELD";
		// Never say "0": short of the plane is still the 1.
		const int Line = std::max(1, 50 - std::abs(FromMid));
		return (FromMid < 0 ? "OWN " : "OPP ") + std::to_string(Line);
	}
}
