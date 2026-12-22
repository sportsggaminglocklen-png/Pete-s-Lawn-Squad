#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GridironField.generated.h"

class UBoxComponent;
class UProceduralMeshComponent;
class UStaticMeshComponent;

/**
 * Regulation field: ground, markings, goalposts and invisible walls at the edge of the apron.
 * Must sit at the world origin, unrotated: midfield is (0,0,0) and the offence attacks +X.
 */
UCLASS()
class GRIDIRON27_API AGridironField : public AActor
{
	GENERATED_BODY()

public:
	AGridironField();

protected:
	virtual void OnConstruction(const FTransform& Transform) override;

private:
	UPROPERTY(VisibleAnywhere, Category = "Gridiron")
	TObjectPtr<UStaticMeshComponent> Ground;

	UPROPERTY(VisibleAnywhere, Category = "Gridiron")
	TObjectPtr<UProceduralMeshComponent> Paint;

	UPROPERTY()
	TArray<TObjectPtr<UStaticMeshComponent>> GoalPosts;

	UPROPERTY()
	TArray<TObjectPtr<UBoxComponent>> Walls;
};
