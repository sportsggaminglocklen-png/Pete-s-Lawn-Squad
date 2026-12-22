// Placeholder art built from the engine's basic shapes.
#pragma once

#include "CoreMinimal.h"

class AActor;
class UPrimitiveComponent;
class USceneComponent;
class UStaticMeshComponent;

namespace GridironPlaceholder
{
	enum class EShape { Cube, Sphere, Cylinder };

	/** Constructor only. Size is in cm; the piece has no collision. */
	UStaticMeshComponent* AddPiece(AActor* Owner, FName Name, USceneComponent* Parent, EShape Shape, const FVector& Location, const FVector& Size);

	/** Not from a constructor: gives the component its own coloured material. */
	void Tint(UPrimitiveComponent* Component, const FLinearColor& Color, int32 MaterialIndex = 0);
}
