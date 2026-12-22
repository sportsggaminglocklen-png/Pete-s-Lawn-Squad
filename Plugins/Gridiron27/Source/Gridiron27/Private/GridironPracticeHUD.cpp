#include "GridironPracticeHUD.h"

#include "Core/FieldLayout.h"
#include "GameFramework/Pawn.h"
#include "GridironBall.h"
#include "GridironPlayerController.h"

void AGridironPracticeHUD::DrawHUD()
{
	Super::DrawHUD();
	const AGridironPlayerController* Player = Cast<AGridironPlayerController>(GetOwningPlayerController());
	const APawn* Runner = Player ? Player->GetPawn() : nullptr;
	if (!Runner)
	{
		return;
	}

	float Y = 30;
	auto Line = [this, &Y](const FString& Text)
	{
		DrawText(Text, FLinearColor::White, 30, Y, nullptr, 1.5f);
		Y += 26;
	};
	const FVector Location = Runner->GetActorLocation();
	constexpr double CmPerSecondToMph = 0.0223694;
	Line(FString::Printf(TEXT("SPOT   %s"), UTF8_TO_TCHAR(Gridiron::DescribeSpot(Location.X, Location.Y).c_str())));
	Line(FString::Printf(TEXT("SPEED  %.1f mph"), Runner->GetVelocity().Size2D() * CmPerSecondToMph));
	if (const AGridironBall* Ball = Player->GetBall())
	{
		const TCHAR* State = TEXT("HELD");
		switch (Ball->GetState())
		{
		case Gridiron::EBallState::InAir: State = TEXT("IN THE AIR"); break;
		case Gridiron::EBallState::Loose: State = TEXT("LOOSE"); break;
		case Gridiron::EBallState::AtRest: State = TEXT("ON THE GROUND"); break;
		default: break;
		}
		Line(FString::Printf(TEXT("BALL   %s"), State));
	}
	Line(TEXT("Move WASD / left stick    Sprint Shift / RT    Throw Space / A    Reset R / Y"));
}
