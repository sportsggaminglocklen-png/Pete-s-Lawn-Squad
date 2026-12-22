#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "UObject/SoftObjectPath.h"
#include "GridironPracticeGameMode.generated.h"

class AGridironBall;
class AGridironPlayerController;

/**
 * Stage 1: one player, one ball, an open field. Builds everything it needs, so any empty level works.
 * Uses the Game Animation Sample character when it is in the project, otherwise AGridironPlayer.
 */
UCLASS()
class GRIDIRON27_API AGridironPracticeGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AGridironPracticeGameMode();

	virtual void RestartPlayer(AController* NewPlayer) override;
	virtual UClass* GetDefaultPawnClassForController_Implementation(AController* InController) override;

	/** Back to the starting spot with the ball in hand. */
	void ResetDrill(AGridironPlayerController* Player);

	/**
	 * Pawns to try, in order. Must be Character-based (not Mover). Override in DefaultGame.ini under
	 * [/Script/Gridiron27.GridironPracticeGameMode] if the sample's character has moved.
	 */
	UPROPERTY(Config, EditDefaultsOnly, Category = "Gridiron")
	TArray<FSoftClassPath> PreferredPawnClasses;

private:
	void PrepareLevel();

	UPROPERTY()
	TObjectPtr<AGridironBall> Ball;
};
