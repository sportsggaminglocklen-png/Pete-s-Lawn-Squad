#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "GridironPlayerController.generated.h"

class AGridironBall;
class AGridironBroadcastCamera;
class UInputAction;
class UInputMappingContext;
struct FInputActionValue;

/**
 * Football controls and the broadcast view, for whichever pawn is possessed.
 * Input is defined in code so that the plugin needs no assets.
 */
UCLASS()
class GRIDIRON27_API AGridironPlayerController : public APlayerController
{
	GENERATED_BODY()

public:
	AGridironPlayerController();

	virtual void PlayerTick(float DeltaTime) override;
	virtual void UpdateRotation(float DeltaTime) override;

	void SetBall(AGridironBall* NewBall);
	AGridironBall* GetBall() const;
	void CutCamera();

protected:
	virtual void BeginPlay() override;
	virtual void SetupInputComponent() override;

private:
	void OnMove(const FInputActionValue& Value);
	void OnSprintStarted();
	void OnSprintEnded();
	void OnThrow();
	void OnResetDrill();

	UPROPERTY()
	TObjectPtr<AGridironBall> Ball;

	UPROPERTY()
	TObjectPtr<AGridironBroadcastCamera> Camera;

	UPROPERTY()
	TObjectPtr<UInputMappingContext> Mapping;

	UPROPERTY()
	TObjectPtr<UInputAction> MoveAction;

	UPROPERTY()
	TObjectPtr<UInputAction> SprintAction;

	UPROPERTY()
	TObjectPtr<UInputAction> ThrowAction;

	UPROPERTY()
	TObjectPtr<UInputAction> ResetAction;
};
