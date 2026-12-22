#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "GridironPlayer.generated.h"

class UStaticMeshComponent;

/** Placeholder football player, used when the Game Animation Sample character is not in the project. */
UCLASS()
class GRIDIRON27_API AGridironPlayer : public ACharacter
{
	GENERATED_BODY()

public:
	AGridironPlayer();

	void SetSprinting(bool bSprint);

	UPROPERTY(EditAnywhere, Category = "Gridiron", meta = (Units = "cm/s"))
	float RunSpeed = 550;

	UPROPERTY(EditAnywhere, Category = "Gridiron", meta = (Units = "cm/s"))
	float SprintSpeed = 880;

protected:
	virtual void OnConstruction(const FTransform& Transform) override;

private:
	UPROPERTY()
	TArray<TObjectPtr<UStaticMeshComponent>> Jersey;

	UPROPERTY()
	TArray<TObjectPtr<UStaticMeshComponent>> Pants;
};
