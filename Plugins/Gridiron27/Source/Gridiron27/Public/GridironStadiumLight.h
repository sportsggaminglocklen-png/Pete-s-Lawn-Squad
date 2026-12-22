#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GridironStadiumLight.generated.h"

class UDirectionalLightComponent;
class USkyAtmosphereComponent;
class USkyLightComponent;

/** Afternoon sun and sky, spawned only in levels that have no sun of their own. */
UCLASS()
class GRIDIRON27_API AGridironStadiumLight : public AActor
{
	GENERATED_BODY()

public:
	AGridironStadiumLight();

private:
	UPROPERTY(VisibleAnywhere, Category = "Gridiron")
	TObjectPtr<UDirectionalLightComponent> Sun;

	UPROPERTY(VisibleAnywhere, Category = "Gridiron")
	TObjectPtr<USkyLightComponent> SkyLight;

	UPROPERTY(VisibleAnywhere, Category = "Gridiron")
	TObjectPtr<USkyAtmosphereComponent> Atmosphere;
};
