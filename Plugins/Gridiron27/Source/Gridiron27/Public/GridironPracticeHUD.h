#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "GridironPracticeHUD.generated.h"

/** Plain text readout for checking the practice field: spot, speed, ball state and controls. */
UCLASS()
class GRIDIRON27_API AGridironPracticeHUD : public AHUD
{
	GENERATED_BODY()

public:
	virtual void DrawHUD() override;
};
